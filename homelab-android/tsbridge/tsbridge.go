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
	"net/netip"
	"net/url"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	_ "tailscale.com/feature/androidbin"
	"tailscale.com/ipn"
	"tailscale.com/logtail"
	"tailscale.com/net/netmon"
	"tailscale.com/tsnet"
)

// StatusListener receives live state updates from the embedded Tailscale bridge.
// Designed for gomobile bind (primitive string parameters only).
type StatusListener interface {
	OnStateChanged(state string, detail string, authURL string, tailscaleIP string, localProxyURL string)
}

type androidIfaceInput struct {
	Name  string   `json:"name"`
	MTU   int      `json:"mtu"`
	CIDRs []string `json:"cidrs"`
}

var (
	mu            sync.Mutex
	srv           *tsnet.Server
	httpSrv       *http.Server
	httpTransport *http.Transport
	cancelFn      context.CancelFunc
	startDoneCh   chan struct{}
	listenerCb    StatusListener
	activeGen     atomic.Uint64
	currentState  = "stopped"
	currentIP     = ""
	currentProxy  = ""
	currentAuth   = ""
	targetRaw     = "https://homelab.tail285279.ts.net"

	ifaceMu       sync.RWMutex
	androidIfaces []netmon.Interface
	lastIfaceSig  string

	logMu    sync.Mutex
	logLines []string

	secureAttrRe = regexp.MustCompile(`(?i);\s*Secure\b`)
	domainAttrRe = regexp.MustCompile(`(?i);\s*Domain=[^;]+`)
)

const maxLogLines = 80

func init() {
	// Android 11+ (API 30+) blocks NETLINK_ROUTE for app UIDs so Go's net.Interfaces()
	// fails with permission denied. Register a getter backed by Android ConnectivityManager
	// (via SetAndroidInterfaces), falling back to tailscale.com/feature/androidbin.
	netmon.RegisterInterfaceGetter(getInterfacesForNetmon)
}

func appendLog(format string, args ...any) {
	msg := fmt.Sprintf(format, args...)
	line := time.Now().Format("15:04:05") + " " + msg
	log.Print(msg)

	logMu.Lock()
	logLines = append(logLines, line)
	if len(logLines) > maxLogLines {
		logLines = logLines[len(logLines)-maxLogLines:]
	}
	logMu.Unlock()
}

// GetDebugLogs returns recent tsbridge/tsnet diagnostic lines.
func GetDebugLogs() string {
	logMu.Lock()
	defer logMu.Unlock()
	return strings.Join(logLines, "\n")
}

// ClearDebugLogs resets the in-memory log buffer.
func ClearDebugLogs() {
	logMu.Lock()
	logLines = nil
	logMu.Unlock()
}

func getInterfacesForNetmon() ([]netmon.Interface, error) {
	ifaceMu.RLock()
	cached := make([]netmon.Interface, len(androidIfaces))
	copy(cached, androidIfaces)
	ifaceMu.RUnlock()

	if len(cached) > 0 {
		return cached, nil
	}

	ifs, err := net.Interfaces()
	if err == nil {
		ret := make([]netmon.Interface, len(ifs))
		for i := range ifs {
			ret[i].Interface = &ifs[i]
		}
		return ret, nil
	}

	if fb, ok := netmon.HookInterfacesFallback.GetOk(); ok {
		if ret, fbErr := fb(); fbErr == nil && len(ret) > 0 {
			return ret, nil
		}
	}
	return nil, err
}

// SetAndroidInterfaces receives active network interfaces from Android ConnectivityManager as JSON:
// [{"name":"wlan0","mtu":1500,"cidrs":["192.168.1.50/24"]}]
func SetAndroidInterfaces(jsonStr string) {
	jsonStr = strings.TrimSpace(jsonStr)
	if jsonStr == "" {
		ifaceMu.Lock()
		androidIfaces = nil
		ifaceMu.Unlock()
		return
	}

	var parsed []androidIfaceInput
	if err := json.Unmarshal([]byte(jsonStr), &parsed); err != nil {
		appendLog("[tsbridge] SetAndroidInterfaces parse error: %v", err)
		return
	}

	var built []netmon.Interface
	for idx, item := range parsed {
		name := strings.TrimSpace(item.Name)
		if name == "" {
			name = fmt.Sprintf("android%d", idx)
		}
		mtu := item.MTU
		if mtu <= 0 {
			mtu = 1500
		}
		var addrs []net.Addr
		for _, cidr := range item.CIDRs {
			pfx, err := netip.ParsePrefix(strings.TrimSpace(cidr))
			if err != nil {
				continue
			}
			addr := pfx.Addr().Unmap()
			bits := addr.BitLen()
			mask := net.CIDRMask(pfx.Bits(), bits)
			addrs = append(addrs, &net.IPNet{
				IP:   addr.AsSlice(),
				Mask: mask,
			})
		}
		if len(addrs) == 0 {
			continue
		}
		built = append(built, netmon.Interface{
			Interface: &net.Interface{
				Index: idx + 1,
				MTU:   mtu,
				Name:  name,
				Flags: net.FlagUp | net.FlagRunning,
			},
			AltAddrs: addrs,
		})
	}

	ifaceMu.Lock()
	androidIfaces = built
	changed := lastIfaceSig != jsonStr
	lastIfaceSig = jsonStr
	ifaceMu.Unlock()
	if changed {
		appendLog("[tsbridge] synced %d Android network interface(s)", len(built))
		NotifyNetworkChanged()
	}
}

// NotifyNetworkChanged flushes stale pooled HTTP connections when Android roams
// between Wi-Fi and cellular so requests recover immediately instead of hanging on dead sockets.
func NotifyNetworkChanged() {
	mu.Lock()
	tr := httpTransport
	mu.Unlock()
	if tr != nil {
		tr.CloseIdleConnections()
		appendLog("[tsbridge] flushed idle proxy connections after network change")
	}
}

// SetDNSServers logs the active Android DNS servers for diagnostics.
// Go's Android cgo resolver already delegates directly to bionic/dnsproxyd.
func SetDNSServers(csv string) {
	if strings.TrimSpace(csv) != "" {
		appendLog("[tsbridge] Android DNS servers: %s", csv)
	}
}

func emitForGen(gen uint64, state, detail, authURL, tsIP, proxyURL string) {
	if gen != 0 && activeGen.Load() != gen {
		return
	}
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
	stopInternal(false)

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
	// Battery/data: skip uploading tsnet debug logs to Tailscale's log server (local ring buffer still kept).
	_ = os.Setenv("TS_NO_LOGS_NO_SUPPORT", "true")
	logtail.Disable()
	_ = os.MkdirAll(filepath.Join(stateDir, "tmp"), 0700)

	gen := activeGen.Add(1)
	ctx, cancel := context.WithCancel(context.Background())
	sDone := make(chan struct{})

	appendLog("[tsbridge] starting gen=%d host=%s target=%s", gen, hostname, targetURL)

	s := &tsnet.Server{
		Dir:      tsDir,
		Hostname: hostname,
		AuthKey:  strings.TrimSpace(authKey),
		Logf: func(format string, args ...any) {
			appendLog("[tsnet] "+format, args...)
		},
		UserLogf: func(format string, args ...any) {
			appendLog("[tsnet-user] "+format, args...)
		},
	}

	// Prefer a stable loopback port so WebView origin (cookies, localStorage, IndexedDB,
	// service worker caches) survives app restarts and updates; fall back to an ephemeral port
	// only if the preferred port is temporarily occupied.
	const preferredLoopbackAddr = "127.0.0.1:47891"
	ln, err := net.Listen("tcp", preferredLoopbackAddr)
	if err != nil {
		appendLog("[tsbridge] preferred port %s busy (%v), falling back to ephemeral port", preferredLoopbackAddr, err)
		ln, err = net.Listen("tcp", "127.0.0.1:0")
	}
	if err != nil {
		cancel()
		close(sDone)
		return fmt.Errorf("listen loopback: %w", err)
	}
	proxyURL := "http://" + ln.Addr().String()

	isRawIP := net.ParseIP(parsedTarget.Hostname()) != nil
	transport := &http.Transport{
		DialContext: func(ctx context.Context, network, addr string) (net.Conn, error) {
			dCtx, dCancel := context.WithTimeout(ctx, 15*time.Second)
			defer dCancel()
			return s.Dial(dCtx, network, addr)
		},
		TLSClientConfig: &tls.Config{
			ServerName:         parsedTarget.Hostname(),
			InsecureSkipVerify: isRawIP,
		},
		ForceAttemptHTTP2:     false, // Keep HTTP/1.1 so WebSocket Upgrade works natively
		MaxIdleConns:          64,
		MaxIdleConnsPerHost:   32, // Crucial: Go defaults to 2, causing repeated TLS handshakes per page load!
		MaxConnsPerHost:       64,
		IdleConnTimeout:       90 * time.Second,
		TLSHandshakeTimeout:   15 * time.Second,
		ExpectContinueTimeout: 2 * time.Second,
		WriteBufferSize:       64 * 1024,
		ReadBufferSize:        64 * 1024,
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
			appendLog("[tsbridge] proxy error (%s %s): %v", r.Method, r.URL.Path, proxyErr)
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
	httpTransport = transport
	cancelFn = cancel
	startDoneCh = sDone
	listenerCb = listener
	currentProxy = proxyURL
	currentIP = ""
	currentAuth = ""
	targetRaw = targetURL
	mu.Unlock()

	emitForGen(gen, "starting", "กำลังเปิดเอนจิน Tailscale ภายในแอป...", "", "", proxyURL)

	go func() {
		if err := hSrv.Serve(ln); err != nil && err != http.ErrServerClosed {
			appendLog("[tsbridge] proxy serve error: %v", err)
		}
	}()

	go runTailscaleLifecycle(ctx, gen, s, sDone, proxyURL)
	return nil
}

func runTailscaleLifecycle(ctx context.Context, gen uint64, s *tsnet.Server, sDone chan struct{}, proxyURL string) {
	if err := s.Start(); err != nil {
		close(sDone)
		appendLog("[tsbridge] s.Start failed: %v", err)
		emitForGen(gen, "error", "เปิด Tailscale ไม่สำเร็จ: "+err.Error(), "", "", proxyURL)
		return
	}
	close(sDone)
	appendLog("[tsbridge] tsnet started, acquiring LocalClient")

	lc, err := s.LocalClient()
	if err != nil {
		appendLog("[tsbridge] LocalClient failed: %v", err)
		emitForGen(gen, "error", "LocalClient failed: "+err.Error(), "", "", proxyURL)
		return
	}

	// Watch IPN bus for instant AuthURL / Running / Error notifications
	busCh := make(chan ipn.Notify, 16)
	go func() {
		watcher, err := lc.WatchIPNBus(ctx, ipn.NotifyInitialState)
		if err != nil {
			appendLog("[tsbridge] WatchIPNBus error: %v", err)
			return
		}
		defer watcher.Close()
		for {
			n, err := watcher.Next()
			if err != nil {
				return
			}
			select {
			case busCh <- n:
			case <-ctx.Done():
				return
			}
		}
	}()

	loginTriggered := false
	loginAttempts := 0
	var lastLoginAttemptAt time.Time
	consecutiveErrMsgs := 0
	lastState := ""
	lastAuthURL := ""
	needsLoginSince := time.Time{}

	// Battery: polling lc.Status every 1.2 s for the whole app lifetime kept the CPU busy (~72k wakeups/day).
	// Poll fast only while logging in / connecting.
	const statusPollFast = 1200 * time.Millisecond
	const statusPollConnected = 60 * time.Second
	ticker := time.NewTicker(statusPollFast)
	defer ticker.Stop()
	pollSlow := false

	handleRunning := func() {
		stCtx, stCancel := context.WithTimeout(ctx, 5*time.Second)
		st, err := lc.Status(stCtx)
		stCancel()
		if err != nil || len(st.TailscaleIPs) == 0 {
			return
		}
		ip := st.TailscaleIPs[0].String()
		if ip != "" && lastState != "connected" {
			// Connected: state changes still arrive on busCh, so the status poll only needs to be a slow safety net.
			ticker.Reset(statusPollConnected)
			pollSlow = true
			lastState = "connected"
			lastAuthURL = ""
			consecutiveErrMsgs = 0
			loginAttempts = 0
			appendLog("[tsbridge] connected! tailscaleIP=%s proxy=%s", ip, proxyURL)
			emitForGen(gen, "connected", "ท่อ Tailscale เข้ารหัสพร้อมใช้งาน", "", ip, proxyURL)
		}
	}

	for {
		// Dropped out of "connected" (key expiry, re-login): go back to fast polling so login retries stay snappy.
		if lastState != "connected" && pollSlow {
			pollSlow = false
			ticker.Reset(statusPollFast)
		}
		select {
		case <-ctx.Done():
			return

		case n := <-busCh:
			if n.ErrMessage != nil && strings.TrimSpace(*n.ErrMessage) != "" {
				errMsg := strings.TrimSpace(*n.ErrMessage)
				appendLog("[tsbridge] backend ErrMessage: %s", errMsg)
				if lastState != "connected" {
					consecutiveErrMsgs++
					if consecutiveErrMsgs >= 3 {
						emitForGen(gen, "error", "Tailscale ขัดข้อง: "+errMsg, lastAuthURL, "", proxyURL)
					} else {
						emitForGen(gen, "connecting", "Tailscale: "+errMsg, lastAuthURL, "", proxyURL)
					}
				}
			}
			if n.BrowseToURL != nil && strings.TrimSpace(*n.BrowseToURL) != "" {
				u := strings.TrimSpace(*n.BrowseToURL)
				if lastState != "needs_login" || lastAuthURL != u {
					lastState = "needs_login"
					lastAuthURL = u
					consecutiveErrMsgs = 0
					appendLog("[tsbridge] BrowseToURL ready: %s", u)
					emitForGen(gen, "needs_login", "กดปุ่มด้านล่างเพื่อยืนยันบัญชี Tailscale (ทำครั้งเดียว)", u, "", proxyURL)
				}
			}
			if n.State != nil {
				switch *n.State {
				case ipn.Running:
					handleRunning()
				case ipn.NeedsLogin:
					if needsLoginSince.IsZero() {
						needsLoginSince = time.Now()
					}
					if lastAuthURL == "" && lastState != "starting" {
						lastState = "starting"
						emitForGen(gen, "starting", "กำลังขอลิงก์ยืนยันบัญชี Tailscale...", "", "", proxyURL)
					} else if lastAuthURL != "" && lastState != "needs_login" {
						lastState = "needs_login"
						emitForGen(gen, "needs_login", "กดปุ่มด้านล่างเพื่อยืนยันบัญชี Tailscale (ทำครั้งเดียว)", lastAuthURL, "", proxyURL)
					}
				case ipn.NeedsMachineAuth:
					if lastState != "connecting" {
						lastState = "connecting"
						emitForGen(gen, "connecting", "รอการอนุมัติอุปกรณ์นี้ใน Tailscale Admin Console...", "", "", proxyURL)
					}
				case ipn.Starting:
					if lastState != "connecting" {
						lastState = "connecting"
						emitForGen(gen, "connecting", "กำลังเชื่อมท่อ Tailscale Mesh...", "", "", proxyURL)
					}
				case ipn.Stopped, ipn.NoState:
					if lastState == "connected" {
						lastState = "connecting"
						emitForGen(gen, "connecting", "กำลังเชื่อมท่อ Tailscale ใหม่...", "", "", proxyURL)
					}
				}
			}

		case <-ticker.C:
			stCtx, stCancel := context.WithTimeout(ctx, 4*time.Second)
			st, err := lc.Status(stCtx)
			stCancel()
			if err != nil {
				continue
			}

			switch st.BackendState {
			case "NeedsLogin":
				if needsLoginSince.IsZero() {
					needsLoginSince = time.Now()
				}
				shouldRetryLogin := !loginTriggered || (st.AuthURL == "" && loginAttempts < 3 && time.Since(lastLoginAttemptAt) > 16*time.Second)
				if st.AuthURL == "" && shouldRetryLogin && time.Since(needsLoginSince) > 1500*time.Millisecond {
					loginTriggered = true
					loginAttempts++
					lastLoginAttemptAt = time.Now()
					attemptNo := loginAttempts
					appendLog("[tsbridge] triggering StartLoginInteractive (attempt %d/3)", attemptNo)
					go func() {
						lCtx, lCancel := context.WithTimeout(ctx, 12*time.Second)
						defer lCancel()
						if err := lc.StartLoginInteractive(lCtx); err != nil {
							appendLog("[tsbridge] StartLoginInteractive attempt %d error: %v", attemptNo, err)
						}
					}()
				}
				if st.AuthURL != "" && (lastState != "needs_login" || lastAuthURL != st.AuthURL) {
					lastState = "needs_login"
					lastAuthURL = st.AuthURL
					consecutiveErrMsgs = 0
					appendLog("[tsbridge] Status AuthURL ready: %s", st.AuthURL)
					emitForGen(gen, "needs_login", "กดปุ่มด้านล่างเพื่อยืนยันบัญชี Tailscale (ทำครั้งเดียว)", st.AuthURL, "", proxyURL)
				} else if st.AuthURL == "" && loginAttempts >= 3 && time.Since(lastLoginAttemptAt) > 15*time.Second && lastState != "error" {
					lastState = "error"
					emitForGen(gen, "error", "ขอลิงก์ยืนยัน Tailscale ไม่สำเร็จ (หมดเวลา) กรุณาตรวจสอบอินเทอร์เน็ตแล้วลองใหม่", "", "", proxyURL)
				} else if lastState == "" {
					lastState = "starting"
					emitForGen(gen, "starting", "กำลังขอลิงก์ยืนยันบัญชี Tailscale...", "", "", proxyURL)
				}

			case "NeedsMachineAuth":
				if lastState != "connecting" {
					lastState = "connecting"
					emitForGen(gen, "connecting", "รอการอนุมัติอุปกรณ์นี้ใน Tailscale Admin Console...", "", "", proxyURL)
				}

			case "Running":
				handleRunning()

			default:
				if lastState != "connecting" && lastState != "connected" {
					lastState = "connecting"
					emitForGen(gen, "connecting", "กำลังเชื่อมท่อ Tailscale ("+st.BackendState+")...", "", "", proxyURL)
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
	appendLog("[tsbridge] resetting tsnet state in %s", stateDir)
	return os.RemoveAll(filepath.Join(stateDir, "tsnet"))
}

// Stop shuts down the local reverse proxy and embedded Tailscale server safely.
func Stop() {
	stopInternal(true)
}

func stopInternal(notify bool) {
	activeGen.Add(1)

	mu.Lock()
	cancel := cancelFn
	h := httpSrv
	tr := httpTransport
	s := srv
	sDone := startDoneCh
	cancelFn = nil
	httpSrv = nil
	httpTransport = nil
	srv = nil
	startDoneCh = nil
	currentState = "stopped"
	currentIP = ""
	currentAuth = ""
	currentProxy = ""
	cb := listenerCb
	if notify {
		listenerCb = nil
	}
	mu.Unlock()

	if cancel != nil {
		cancel()
	}
	if tr != nil {
		tr.CloseIdleConnections()
	}
	if h != nil {
		ctx, c := context.WithTimeout(context.Background(), 2*time.Second)
		_ = h.Shutdown(ctx)
		c()
	}
	if sDone != nil {
		select {
		case <-sDone:
		case <-time.After(10 * time.Second):
			appendLog("[tsbridge] warning: timed out waiting for s.Start() before Close()")
		}
	}
	if s != nil {
		_ = s.Close()
	}
	if notify && cb != nil {
		cb.OnStateChanged("stopped", "Disconnected", "", "", "")
	}
}
