package tsbridge

import (
	"context"
	"crypto/tls"
	"encoding/json"
	"fmt"
	"log"
	"net"
	"net/http"
	"net/http/httputil"
	"net/url"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"sync"
	"time"

	"tailscale.com/tsnet"
)

// StatusListener receives live state updates from the embedded Tailscale bridge.
// Designed for gomobile bind (primitive string parameters only).
type StatusListener interface {
	OnStateChanged(state string, detail string, authURL string, tailscaleIP string, localProxyURL string)
}

var (
	mu           sync.Mutex
	srv          *tsnet.Server
	httpSrv      *http.Server
	cancelFn     context.CancelFunc
	listenerCb   StatusListener
	currentState = "stopped"
	currentIP    = ""
	currentProxy = ""
	currentAuth  = ""
	targetRaw    = "https://homelab.tail285279.ts.net"

	dnsMu      sync.RWMutex
	dnsServers = []string{"8.8.8.8:53", "1.1.1.1:53", "9.9.9.9:53"}

	secureAttrRe = regexp.MustCompile(`(?i);\s*Secure\b`)
	domainAttrRe = regexp.MustCompile(`(?i);\s*Domain=[^;]+`)
)

func init() {
	// Android lacks /etc/resolv.conf; configure a pure-Go DNS dialer using Android's
	// active DNS servers (supplied via SetDNSServers) with reliable public fallbacks.
	net.DefaultResolver = &net.Resolver{
		PreferGo: true,
		Dial: func(ctx context.Context, network, address string) (net.Conn, error) {
			d := &net.Dialer{Timeout: 4 * time.Second}
			dnsMu.RLock()
			servers := append([]string(nil), dnsServers...)
			dnsMu.RUnlock()
			var lastErr error
			for _, s := range servers {
				conn, err := d.DialContext(ctx, network, s)
				if err == nil {
					return conn, nil
				}
				lastErr = err
			}
			if lastErr == nil {
				lastErr = fmt.Errorf("no DNS servers available")
			}
			return nil, lastErr
		},
	}
}

// SetDNSServers updates upstream DNS servers from Android ConnectivityManager.
// Pass comma-separated IP or IP:port values (e.g. "192.168.1.1,8.8.8.8").
func SetDNSServers(csv string) {
	parts := strings.Split(csv, ",")
	var list []string
	seen := make(map[string]bool)
	for _, p := range parts {
		p = strings.TrimSpace(p)
		if p == "" {
			continue
		}
		if _, _, err := net.SplitHostPort(p); err != nil {
			p = net.JoinHostPort(p, "53")
		}
		if !seen[p] {
			seen[p] = true
			list = append(list, p)
		}
	}
	for _, fb := range []string{"8.8.8.8:53", "1.1.1.1:53"} {
		if !seen[fb] {
			list = append(list, fb)
		}
	}
	dnsMu.Lock()
	dnsServers = list
	dnsMu.Unlock()
}

func emit(state, detail, authURL, tsIP, proxyURL string) {
	mu.Lock()
	currentState = state
	currentAuth = authURL
	if tsIP != "" {
		currentIP = tsIP
	}
	if proxyURL != "" {
		currentProxy = proxyURL
	}
	cb := listenerCb
	mu.Unlock()

	if cb != nil {
		cb.OnStateChanged(state, detail, authURL, tsIP, proxyURL)
	}
}

// GetState returns the current bridge state string.
func GetState() string {
	mu.Lock()
	defer mu.Unlock()
	return currentState
}

// GetLocalProxyURL returns the local reverse proxy URL (e.g. http://127.0.0.1:41234).
func GetLocalProxyURL() string {
	mu.Lock()
	defer mu.Unlock()
	return currentProxy
}

// GetTailscaleIP returns the assigned Tailscale IPv4/IPv6 if connected.
func GetTailscaleIP() string {
	mu.Lock()
	defer mu.Unlock()
	return currentIP
}

// Start launches the embedded userspace Tailscale node (tsnet) and a local HTTP/WebSocket
// reverse proxy pointing to targetURL (e.g. https://homelab.tail285279.ts.net).
func Start(stateDir string, hostname string, authKey string, targetURL string, listener StatusListener) error {
	Stop()

	if stateDir == "" {
		return fmt.Errorf("stateDir is required")
	}
	if hostname == "" {
		hostname = "homelab-android"
	}
	if targetURL == "" {
		targetURL = "https://homelab.tail285279.ts.net"
	}
	parsedTarget, err := url.Parse(targetURL)
	if err != nil || parsedTarget.Host == "" {
		return fmt.Errorf("invalid targetURL: %s", targetURL)
	}

	tsDir := filepath.Join(stateDir, "tsnet")
	if err := os.MkdirAll(tsDir, 0700); err != nil {
		return fmt.Errorf("mkdir stateDir: %w", err)
	}
	_ = os.Setenv("HOME", stateDir)
	_ = os.Setenv("XDG_CONFIG_HOME", stateDir)
	_ = os.Setenv("XDG_CACHE_HOME", stateDir)
	_ = os.Setenv("TMPDIR", filepath.Join(stateDir, "tmp"))
	_ = os.MkdirAll(filepath.Join(stateDir, "tmp"), 0700)

	ctx, cancel := context.WithCancel(context.Background())

	s := &tsnet.Server{
		Dir:      tsDir,
		Hostname: hostname,
		AuthKey:  strings.TrimSpace(authKey),
		Logf: func(format string, args ...any) {
			log.Printf("[tsnet] "+format, args...)
		},
	}

	// Start local reverse proxy on loopback immediately on an available port
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		cancel()
		return fmt.Errorf("listen loopback: %w", err)
	}
	proxyURL := "http://" + ln.Addr().String()

	isRawIP := net.ParseIP(parsedTarget.Hostname()) != nil
	transport := &http.Transport{
		DialContext: s.Dial,
		TLSClientConfig: &tls.Config{
			ServerName:         parsedTarget.Hostname(),
			InsecureSkipVerify: isRawIP,
		},
		ForceAttemptHTTP2:     false, // Keep HTTP/1.1 so WebSocket Upgrade works natively
		MaxIdleConns:          64,
		IdleConnTimeout:       90 * time.Second,
		TLSHandshakeTimeout:   15 * time.Second,
		ExpectContinueTimeout: 2 * time.Second,
	}

	originStr := parsedTarget.Scheme + "://" + parsedTarget.Host
	rp := &httputil.ReverseProxy{
		Transport:     transport,
		FlushInterval: -1, // Flush SSE / streaming responses immediately
		Rewrite: func(pr *httputil.ProxyRequest) {
			pr.SetURL(parsedTarget)
			pr.Out.Host = parsedTarget.Host

			if orig := pr.In.Header.Get("Origin"); orig != "" {
				if strings.HasPrefix(orig, "http://127.0.0.1") || strings.HasPrefix(orig, "http://localhost") {
					pr.Out.Header.Set("Origin", originStr)
				}
			}
			if ref := pr.In.Header.Get("Referer"); ref != "" {
				if strings.HasPrefix(ref, proxyURL) {
					pr.Out.Header.Set("Referer", originStr+strings.TrimPrefix(ref, proxyURL))
				}
			}
		},
		ModifyResponse: func(resp *http.Response) error {
			// Strip Secure & Domain attributes from Set-Cookie so WebView on http://127.0.0.1 keeps lab_session
			if cookies := resp.Header.Values("Set-Cookie"); len(cookies) > 0 {
				resp.Header.Del("Set-Cookie")
				for _, c := range cookies {
					cleaned := secureAttrRe.ReplaceAllString(c, "")
					cleaned = domainAttrRe.ReplaceAllString(cleaned, "")
					resp.Header.Add("Set-Cookie", cleaned)
				}
			}
			// Keep redirects inside the local tunnel instead of jumping to raw https://homelab.tail...
			if loc := resp.Header.Get("Location"); loc != "" {
				for _, prefix := range []string{
					"https://" + parsedTarget.Host,
					"http://" + parsedTarget.Host,
				} {
					if strings.HasPrefix(loc, prefix) {
						rel := strings.TrimPrefix(loc, prefix)
						if rel == "" {
							rel = "/"
						}
						resp.Header.Set("Location", rel)
						break
					}
				}
			}
			return nil
		},
		ErrorHandler: func(w http.ResponseWriter, r *http.Request, proxyErr error) {
			w.Header().Set("Content-Type", "application/json; charset=utf-8")
			w.WriteHeader(http.StatusBadGateway)
			_ = json.NewEncoder(w).Encode(map[string]any{
				"ok":    false,
				"error": "Homelab tunnel error: " + proxyErr.Error(),
			})
		},
	}

	mux := http.NewServeMux()
	mux.HandleFunc("/__homelab_bridge/health", func(w http.ResponseWriter, r *http.Request) {
		mu.Lock()
		payload := map[string]any{
			"ok":          currentState == "connected",
			"state":       currentState,
			"tailscaleIP": currentIP,
			"proxyURL":    currentProxy,
			"authURL":     currentAuth,
			"target":      targetRaw,
		}
		mu.Unlock()
		w.Header().Set("Content-Type", "application/json; charset=utf-8")
		_ = json.NewEncoder(w).Encode(payload)
	})
	mux.Handle("/", rp)

	hSrv := &http.Server{
		Handler:           mux,
		ReadHeaderTimeout: 30 * time.Second,
	}

	mu.Lock()
	srv = s
	httpSrv = hSrv
	cancelFn = cancel
	listenerCb = listener
	currentProxy = proxyURL
	currentIP = ""
	currentAuth = ""
	targetRaw = targetURL
	mu.Unlock()

	emit("starting", "Starting embedded Tailscale engine...", "", "", proxyURL)

	go func() {
		if err := hSrv.Serve(ln); err != nil && err != http.ErrServerClosed {
			log.Printf("[tsbridge] proxy serve error: %v", err)
		}
	}()

	go runTailscaleLifecycle(ctx, s, proxyURL)
	return nil
}

func runTailscaleLifecycle(ctx context.Context, s *tsnet.Server, proxyURL string) {
	if err := s.Start(); err != nil {
		emit("error", "Tailscale start failed: "+err.Error(), "", "", proxyURL)
		return
	}

	lc, err := s.LocalClient()
	if err != nil {
		emit("error", "LocalClient failed: "+err.Error(), "", "", proxyURL)
		return
	}

	// Trigger Up in background so control plane connects cleanly
	go func() {
		_, _ = s.Up(ctx)
	}()

	loginTriggered := false
	lastState := ""
	lastAuthURL := ""

	ticker := time.NewTicker(800 * time.Millisecond)
	defer ticker.Stop()

	for {
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
			stCtx, stCancel := context.WithTimeout(ctx, 5*time.Second)
			st, err := lc.Status(stCtx)
			stCancel()
			if err != nil {
				continue
			}

			switch st.BackendState {
			case "NeedsLogin":
				if st.AuthURL == "" && !loginTriggered {
					loginTriggered = true
					go func() {
						lCtx, lCancel := context.WithTimeout(ctx, 10*time.Second)
						defer lCancel()
						_ = lc.StartLoginInteractive(lCtx)
					}()
				}
				if st.AuthURL != "" && (lastState != "needs_login" || lastAuthURL != st.AuthURL) {
					lastState = "needs_login"
					lastAuthURL = st.AuthURL
					emit("needs_login", "Sign in to Tailscale to link this device", st.AuthURL, "", proxyURL)
				} else if lastState == "" {
					lastState = "starting"
					emit("starting", "Requesting Tailscale login link...", "", "", proxyURL)
				}

			case "Running":
				ip := ""
				if len(st.TailscaleIPs) > 0 {
					ip = st.TailscaleIPs[0].String()
				}
				if ip != "" && lastState != "connected" {
					lastState = "connected"
					lastAuthURL = ""
					emit("connected", "Encrypted Tailscale tunnel ready", "", ip, proxyURL)
				}

			default:
				if lastState != "connecting" && lastState != "connected" {
					lastState = "connecting"
					emit("connecting", "Connecting to Tailscale mesh ("+st.BackendState+")...", "", "", proxyURL)
				}
			}
		}
	}
}

// ResetState stops the node and clears saved Tailscale credentials so the user can sign in again.
func ResetState(stateDir string) error {
	Stop()
	if stateDir == "" {
		return nil
	}
	return os.RemoveAll(filepath.Join(stateDir, "tsnet"))
}

// Stop shuts down the local reverse proxy and embedded Tailscale server.
func Stop() {
	mu.Lock()
	cancel := cancelFn
	h := httpSrv
	s := srv
	cancelFn = nil
	httpSrv = nil
	srv = nil
	currentState = "stopped"
	currentIP = ""
	currentAuth = ""
	currentProxy = ""
	cb := listenerCb
	mu.Unlock()

	if cancel != nil {
		cancel()
	}
	if h != nil {
		ctx, c := context.WithTimeout(context.Background(), 2*time.Second)
		_ = h.Shutdown(ctx)
		c()
	}
	if s != nil {
		_ = s.Close()
	}
	if cb != nil {
		cb.OnStateChanged("stopped", "Disconnected", "", "", "")
	}
}
