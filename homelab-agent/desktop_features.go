package main

import (
	"encoding/json"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"
)

const (
	defaultDashboardBaseURL = "https://homelab.tail285279.ts.net"
	maxDropFileBytes        = 250 * 1024 * 1024
	maxClipboardBytes       = 256 * 1024
	maxDroppedHistory       = 25
)

const (
	defaultDashboardHost = "homelab.tail285279.ts.net"
	defaultTailnetIP     = "100.93.214.79"
)

// appHostResolverRule pins the tailnet hostname to homelab's Tailscale IP.
// Edge/Chrome with Secure DNS (DoH) resolve *.ts.net through public DNS, which answers with
// Funnel ingress IPs where :443 is closed, so the app window dies with ERR_FAILED while
// curl/Tailscale are fine. HOMELAB_TAILNET_IP overrides the IP; "off" disables the rule.
func appHostResolverRule(rawURL string) string {
	u, err := url.Parse(rawURL)
	if err != nil || !strings.EqualFold(u.Hostname(), defaultDashboardHost) {
		return ""
	}
	ip := strings.TrimSpace(os.Getenv("HOMELAB_TAILNET_IP"))
	if strings.EqualFold(ip, "off") {
		return ""
	}
	if ip == "" {
		ip = defaultTailnetIP
	}
	if net.ParseIP(ip) == nil {
		return ""
	}
	return "--host-resolver-rules=MAP " + defaultDashboardHost + " " + ip
}

// buildAppLaunchArgs builds the msedge/chrome command line for an app-mode window.
// A dedicated profileDir keeps the window out of the user's browsing profile (cached DNS/DoH state,
// extensions, stale service workers) and makes it its own browser process, which is required for
// --host-resolver-rules to take effect (switches are ignored when handed off to a running browser).
func buildAppLaunchArgs(rawURL, profileDir string, extra ...string) []string {
	args := make([]string, 0, 10+len(extra))
	if profileDir != "" {
		args = append(args,
			"--user-data-dir="+profileDir, "--no-first-run", "--no-default-browser-check",
			// Keep the dedicated window clean: no "unsupported flag" infobar, no Edge sync/sign-in popup.
			"--test-type", "--disable-sync", "--disable-signin-promo",
			"--disable-features=msImplicitSignin,msEdgeImplicitSignin,EdgeImplicitSignin")
		if rule := appHostResolverRule(rawURL); rule != "" {
			args = append(args, rule)
		}
	}
	args = append(args, "--app="+rawURL)
	return append(args, extra...)
}

func dashboardWebURL(relPath string) string {
	base := strings.TrimSpace(os.Getenv("HOMELAB_DASHBOARD_URL"))
	if base == "" {
		base = defaultDashboardBaseURL
	}
	base = strings.TrimRight(base, "/")
	if relPath == "" || relPath == "/" {
		return base + "/"
	}
	if !strings.HasPrefix(relPath, "/") {
		relPath = "/" + relPath
	}
	return base + relPath
}

type DesktopPrefs struct {
	OpenDashboardOnStartup bool   `json:"openDashboardOnStartup"`
	NotificationsEnabled   bool   `json:"notificationsEnabled"`
	DropFolderEnabled      bool   `json:"dropFolderEnabled"`
	DropFolderPath         string `json:"dropFolderPath"`
}

type DroppedFileRecord struct {
	ID          string `json:"id"`
	Filename    string `json:"filename"`
	Size        int64  `json:"size"`
	UploadedAt  string `json:"uploadedAt"`
	DownloadURL string `json:"downloadUrl,omitempty"`
	SavedPath   string `json:"savedPath,omitempty"`
	Status      string `json:"status"`
	Error       string `json:"error,omitempty"`
}

type SharedClipboardPayload struct {
	Seq        int64  `json:"seq"`
	Text       string `json:"text"`
	SourceNode string `json:"sourceNode"`
	UpdatedAt  string `json:"updatedAt"`
	Size       int    `json:"size"`
}

type AppShortcut struct {
	Key   string `json:"key"`
	Label string `json:"label"`
	Path  string `json:"path"`
}

var desktopAppShortcuts = []AppShortcut{
	{Key: "dashboard", Label: "🏠 Dashboard", Path: "/"},
	{Key: "gemini", Label: "💬 AI Chat (วาฮิด)", Path: "/gemini"},
	{Key: "call", Label: "📞 โทรหาวาฮิด", Path: "/call"},
	{Key: "health", Label: "❤️ สุขภาพ", Path: "/health"},
	{Key: "map", Label: "🗺️ แผนที่", Path: "/map"},
	{Key: "pdf", Label: "📄 PDF Studio", Path: "/pdf"},
	{Key: "keep", Label: "📝 Google Keep", Path: "/keep"},
	{Key: "browser", Label: "🌐 Lab Browser", Path: "/lab-browser"},
}

func defaultDesktopPrefs() DesktopPrefs {
	return DesktopPrefs{
		OpenDashboardOnStartup: false,
		NotificationsEnabled:   true,
		DropFolderEnabled:      true,
		DropFolderPath:         getDefaultDropFolderPath(),
	}
}

func resolveDropFolderPath(prefs DesktopPrefs) string {
	p := strings.TrimSpace(prefs.DropFolderPath)
	if p == "" {
		p = getDefaultDropFolderPath()
	}
	return p
}

func ensureDropFolderExists(dir string) (string, error) {
	dir = strings.TrimSpace(dir)
	if dir == "" {
		dir = getDefaultDropFolderPath()
	}
	if err := os.MkdirAll(dir, 0755); err != nil {
		return dir, err
	}
	return dir, nil
}

func shouldIgnoreDropFile(name string) bool {
	if name == "" {
		return true
	}
	lower := strings.ToLower(name)
	if strings.HasPrefix(lower, ".") || strings.HasPrefix(lower, "~$") {
		return true
	}
	if lower == "desktop.ini" || lower == "thumbs.db" || lower == "uploaded" {
		return true
	}
	for _, suf := range []string{".tmp", ".temp", ".part", ".crdownload", ".download", ".partial"} {
		if strings.HasSuffix(lower, suf) {
			return true
		}
	}
	return false
}

type dropFileProbe struct {
	size       int64
	modTime    time.Time
	stableHits int
	retryAfter time.Time
	failCount  int
}

// nextDropRetryDelay returns capped exponential backoff and never gives up permanently,
// so files dropped during a server restart upload automatically once the Hub is back.
func nextDropRetryDelay(failCount int) time.Duration {
	switch {
	case failCount <= 1:
		return 15 * time.Second
	case failCount == 2:
		return 30 * time.Second
	case failCount == 3:
		return 1 * time.Minute
	case failCount == 4:
		return 2 * time.Minute
	case failCount == 5:
		return 5 * time.Minute
	default:
		return 10 * time.Minute
	}
}

func uploadFileToHubInbox(filePath string) (*DroppedFileRecord, error) {
	st, err := os.Stat(filePath)
	if err != nil {
		return nil, err
	}
	if st.IsDir() {
		return nil, fmt.Errorf("cannot upload directory")
	}
	if st.Size() <= 0 {
		return nil, fmt.Errorf("empty file")
	}
	if st.Size() > maxDropFileBytes {
		return nil, fmt.Errorf("ไฟล์ใหญ่เกิน 250 MB (%d bytes)", st.Size())
	}

	filename := filepath.Base(filePath)
	relPath := fmt.Sprintf("/api/agent-hub/agent/inbox?nodeId=%s&filename=%s",
		url.QueryEscape(agentCfg.NodeID),
		url.QueryEscape(filename),
	)

	endpointMutex.RLock()
	activeEP := currentEndpoint
	endpointMutex.RUnlock()

	candidates := make([]string, 0, len(agentCfg.HubURLs)+1)
	if activeEP != "" {
		candidates = append(candidates, activeEP)
	}
	for _, u := range agentCfg.HubURLs {
		if u != activeEP {
			candidates = append(candidates, u)
		}
	}

	var lastErr error
	for _, base := range candidates {
		f, err := os.Open(filePath)
		if err != nil {
			return nil, err
		}
		req, err := http.NewRequest("POST", base+relPath, f)
		if err != nil {
			f.Close()
			lastErr = err
			continue
		}
		req.ContentLength = st.Size()
		req.Header.Set("X-Agent-Token", agentCfg.Token)
		req.Header.Set("X-Agent-Node", agentCfg.NodeID)
		req.Header.Set("X-Agent-Version", AgentVersion)
		req.Header.Set("Content-Type", "application/octet-stream")

		client := transferClient
		if client == nil {
			client = httpClient
		}
		if client == nil {
			client = http.DefaultClient
		}
		resp, err := client.Do(req)
		f.Close()
		if err != nil {
			lastErr = err
			continue
		}
		body, _ := io.ReadAll(io.LimitReader(resp.Body, 16384))
		resp.Body.Close()

		if resp.StatusCode >= 502 && resp.StatusCode <= 504 {
			lastErr = fmt.Errorf("gateway %d from %s", resp.StatusCode, base)
			continue
		}
		if resp.StatusCode != 200 {
			return nil, fmt.Errorf("HTTP %d: %s", resp.StatusCode, strings.TrimSpace(string(body)))
		}

		endpointMutex.Lock()
		currentEndpoint = base
		endpointMutex.Unlock()

		var parsed struct {
			OK   bool `json:"ok"`
			Item struct {
				ID          string `json:"id"`
				Filename    string `json:"filename"`
				Size        int64  `json:"size"`
				SavedPath   string `json:"savedPath"`
				DownloadURL string `json:"downloadUrl"`
				CreatedAt   string `json:"createdAt"`
			} `json:"item"`
			Error string `json:"error"`
		}
		if err := json.Unmarshal(body, &parsed); err != nil {
			return nil, err
		}
		if !parsed.OK {
			return nil, fmt.Errorf("upload rejected: %s", parsed.Error)
		}
		rec := &DroppedFileRecord{
			ID:          parsed.Item.ID,
			Filename:    parsed.Item.Filename,
			Size:        parsed.Item.Size,
			UploadedAt:  parsed.Item.CreatedAt,
			DownloadURL: parsed.Item.DownloadURL,
			SavedPath:   parsed.Item.SavedPath,
			Status:      "uploaded",
		}
		if rec.Filename == "" {
			rec.Filename = filename
		}
		if rec.UploadedAt == "" {
			rec.UploadedAt = time.Now().UTC().Format(time.RFC3339)
		}
		return rec, nil
	}
	if lastErr == nil {
		lastErr = fmt.Errorf("no hub endpoint available")
	}
	return nil, lastErr
}

func archiveUploadedDropFile(dropDir, filePath string) (string, error) {
	dayDir := filepath.Join(dropDir, "Uploaded", time.Now().Format("2006-01-02"))
	if err := os.MkdirAll(dayDir, 0755); err != nil {
		return "", err
	}
	base := filepath.Base(filePath)
	ext := filepath.Ext(base)
	stem := strings.TrimSuffix(base, ext)
	dst := filepath.Join(dayDir, base)
	for i := 1; i <= 100; i++ {
		if _, err := os.Stat(dst); os.IsNotExist(err) {
			break
		}
		dst = filepath.Join(dayDir, fmt.Sprintf("%s_%d%s", stem, i, ext))
	}
	if err := os.Rename(filePath, dst); err != nil {
		// Fallback copy + remove in case of cross-device rename
		in, rErr := os.Open(filePath)
		if rErr != nil {
			return "", err
		}
		out, wErr := os.Create(dst)
		if wErr != nil {
			in.Close()
			return "", wErr
		}
		_, cErr := io.Copy(out, in)
		in.Close()
		out.Close()
		if cErr != nil {
			_ = os.Remove(dst)
			return "", cErr
		}
		_ = os.Remove(filePath)
	}
	return dst, nil
}

func startDropFolderWatcher(stopCh <-chan struct{}) {
	go func() {
		prefs := runtimeState.DesktopPrefs()
		dropDir := resolveDropFolderPath(prefs)
		if prefs.DropFolderEnabled {
			if _, err := ensureDropFolderExists(dropDir); err == nil {
				runtimeState.RecordEvent("info", "เปิดเฝ้าดูโฟลเดอร์ส่งไฟล์: "+dropDir)
			}
		}

		probes := make(map[string]*dropFileProbe)
		ticker := time.NewTicker(3 * time.Second)
		defer ticker.Stop()

		for {
			select {
			case <-stopCh:
				return
			case <-ticker.C:
				curPrefs := runtimeState.DesktopPrefs()
				if !curPrefs.DropFolderEnabled {
					continue
				}
				dir := resolveDropFolderPath(curPrefs)
				if _, err := os.Stat(dir); os.IsNotExist(err) {
					_ = os.MkdirAll(dir, 0755)
					continue
				}
				entries, err := os.ReadDir(dir)
				if err != nil {
					continue
				}
				seen := make(map[string]bool)
				now := time.Now()
				for _, entry := range entries {
					if entry.IsDir() {
						continue
					}
					name := entry.Name()
					if shouldIgnoreDropFile(name) {
						continue
					}
					fullPath := filepath.Join(dir, name)
					info, err := entry.Info()
					if err != nil || info.Size() <= 0 {
						continue
					}
					seen[fullPath] = true

					p, ok := probes[fullPath]
					if !ok || p.size != info.Size() || !p.modTime.Equal(info.ModTime()) {
						probes[fullPath] = &dropFileProbe{
							size:       info.Size(),
							modTime:    info.ModTime(),
							stableHits: 1,
						}
						continue
					}
					if !p.retryAfter.IsZero() && now.Before(p.retryAfter) {
						continue
					}
					p.stableHits++
					if p.stableHits < 2 {
						continue
					}

					// File is stable across 2 polls — upload to Homelab Inbox
					rec, upErr := uploadFileToHubInbox(fullPath)
					if upErr != nil {
						p.failCount++
						backoff := nextDropRetryDelay(p.failCount)
						p.retryAfter = now.Add(backoff)
						if p.failCount == 1 || p.failCount == 5 {
							runtimeState.RecordEvent("warn", fmt.Sprintf("ส่งไฟล์ %s ไม่สำเร็จครั้งที่ %d (จะลองใหม่อัตโนมัติใน %v): %v", name, p.failCount, backoff, upErr))
						}
						continue
					}

					delete(probes, fullPath)
					_, _ = archiveUploadedDropFile(dir, fullPath)
					runtimeState.RecordDroppedFile(*rec)
					runtimeState.RecordEvent("info", fmt.Sprintf("📤 ส่งไฟล์เข้า Homelab แล้ว: %s (%s)", rec.Filename, formatHumanBytes(rec.Size)))
					if curPrefs.NotificationsEnabled {
						notifyDesktopBalloon(
							"ส่งไฟล์เข้า Homelab แล้ว",
							fmt.Sprintf("%s (%s) — ย้ายไปเก็บในโฟลเดอร์ Uploaded แล้ว", rec.Filename, formatHumanBytes(rec.Size)),
							"info",
						)
					}
				}
				for k := range probes {
					if !seen[k] {
						delete(probes, k)
					}
				}
			}
		}
	}()
}

func formatHumanBytes(b int64) string {
	if b < 1024 {
		return fmt.Sprintf("%d B", b)
	}
	const unit = 1024
	div, exp := int64(unit), 0
	for n := b / unit; n >= unit && exp < 3; n /= unit {
		div *= unit
		exp++
	}
	units := []string{"KB", "MB", "GB", "TB"}
	return fmt.Sprintf("%.1f %s", float64(b)/float64(div), units[exp])
}

func pushClipboardToHub() (*SharedClipboardPayload, error) {
	text, err := getSystemClipboardText()
	if err != nil {
		return nil, err
	}
	if strings.TrimSpace(text) == "" {
		return nil, fmt.Errorf("ไม่มีข้อความใน Clipboard")
	}
	if len(text) > maxClipboardBytes {
		return nil, fmt.Errorf("ข้อความใน Clipboard ยาวเกิน 256 KB")
	}
	reqBody, _ := json.Marshal(map[string]interface{}{
		"text":       text,
		"sourceNode": agentCfg.NodeID,
	})
	resp, _, err := doHubRequest(httpClient, "POST", "/api/agent-hub/agent/clipboard", reqBody, "application/json")
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	raw, _ := io.ReadAll(io.LimitReader(resp.Body, 16384))
	if resp.StatusCode != 200 {
		return nil, fmt.Errorf("HTTP %d: %s", resp.StatusCode, strings.TrimSpace(string(raw)))
	}
	var out struct {
		OK        bool                    `json:"ok"`
		Clipboard *SharedClipboardPayload `json:"clipboard"`
		Error     string                  `json:"error"`
	}
	if err := json.Unmarshal(raw, &out); err != nil {
		return nil, err
	}
	if !out.OK || out.Clipboard == nil {
		return nil, fmt.Errorf("ส่ง Clipboard ไม่สำเร็จ: %s", out.Error)
	}
	runtimeState.RecordClipboardSync("push", out.Clipboard)
	runtimeState.RecordEvent("info", fmt.Sprintf("📋 ส่ง Clipboard ไปยัง Homelab แล้ว (%d ตัวอักษร)", len([]rune(text))))
	return out.Clipboard, nil
}

func pullClipboardFromHub() (*SharedClipboardPayload, error) {
	resp, _, err := doHubRequest(httpClient, "GET", "/api/agent-hub/agent/clipboard", nil, "")
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	raw, _ := io.ReadAll(io.LimitReader(resp.Body, maxClipboardBytes+16384))
	if resp.StatusCode != 200 {
		return nil, fmt.Errorf("HTTP %d: %s", resp.StatusCode, strings.TrimSpace(string(raw)))
	}
	var out struct {
		OK        bool                    `json:"ok"`
		Clipboard *SharedClipboardPayload `json:"clipboard"`
		Error     string                  `json:"error"`
	}
	if err := json.Unmarshal(raw, &out); err != nil {
		return nil, err
	}
	if !out.OK {
		return nil, fmt.Errorf("ดึง Clipboard ไม่สำเร็จ: %s", out.Error)
	}
	if out.Clipboard == nil || out.Clipboard.Text == "" {
		return nil, fmt.Errorf("ยังไม่มีข้อความใน Clipboard ของ Homelab")
	}
	if err := setSystemClipboardText(out.Clipboard.Text); err != nil {
		return nil, err
	}
	runtimeState.RecordClipboardSync("pull", out.Clipboard)
	runtimeState.RecordEvent("info", fmt.Sprintf("📥 ดึง Clipboard จาก Homelab แล้ว (จาก %s)", out.Clipboard.SourceNode))
	return out.Clipboard, nil
}

type hubNotificationItem struct {
	ID        string `json:"id"`
	Title     string `json:"title"`
	Body      string `json:"body"`
	URL       string `json:"url"`
	Priority  string `json:"priority"`
	CreatedAt string `json:"createdAt"`
}

func fetchHubNotifications(since string, limit int) ([]hubNotificationItem, string, int, error) {
	rel := fmt.Sprintf("/api/agent-hub/agent/notifications?limit=%d", limit)
	if since != "" {
		rel += "&since=" + url.QueryEscape(since)
	}
	resp, _, err := doHubRequest(httpClient, "GET", rel, nil, "")
	if err != nil {
		return nil, "", 0, err
	}
	defer resp.Body.Close()
	raw, _ := io.ReadAll(io.LimitReader(resp.Body, 256*1024))
	if resp.StatusCode != 200 {
		return nil, "", resp.StatusCode, fmt.Errorf("HTTP %d", resp.StatusCode)
	}
	var parsed struct {
		OK            bool                  `json:"ok"`
		Notifications []hubNotificationItem `json:"notifications"`
		Items         []hubNotificationItem `json:"items"`
		LatestID      string                `json:"latestId"`
	}
	if err := json.Unmarshal(raw, &parsed); err != nil {
		return nil, "", resp.StatusCode, err
	}
	items := parsed.Notifications
	if len(items) == 0 && len(parsed.Items) > 0 {
		items = parsed.Items
	}
	latest := parsed.LatestID
	if latest == "" && len(items) > 0 {
		latest = items[len(items)-1].ID
	}
	return items, latest, resp.StatusCode, nil
}

var notifDedupeMu sync.Mutex
var notifSeenIDs = make(map[string]time.Time)

func markNotificationSeen(id string) bool {
	if id == "" {
		return true
	}
	notifDedupeMu.Lock()
	defer notifDedupeMu.Unlock()
	if _, exists := notifSeenIDs[id]; exists {
		return false
	}
	now := time.Now()
	notifSeenIDs[id] = now
	if len(notifSeenIDs) > 200 {
		for k, t := range notifSeenIDs {
			if now.Sub(t) > 24*time.Hour {
				delete(notifSeenIDs, k)
			}
		}
	}
	return true
}

func startNotificationListener(stopCh <-chan struct{}) {
	go func() {
		// Wait briefly for initial heartbeat to pick the best endpoint
		select {
		case <-stopCh:
			return
		case <-time.After(4 * time.Second):
		}

		lastID := ""
		seeded := false
		failStreak := 0

		for {
			waitDur := 8 * time.Second
			if failStreak > 0 {
				sec := 8 * (1 << minInt(failStreak, 3))
				if sec > 60 {
					sec = 60
				}
				waitDur = time.Duration(sec) * time.Second
			}

			if !seeded {
				items, latest, statusCode, err := fetchHubNotifications("", 1)
				if err == nil && statusCode == 200 {
					seeded = true
					failStreak = 0
					if latest != "" {
						lastID = latest
						markNotificationSeen(latest)
					} else if len(items) > 0 {
						lastID = items[len(items)-1].ID
						markNotificationSeen(lastID)
					}
				} else {
					failStreak++
				}
			} else if runtimeState.DesktopPrefs().NotificationsEnabled {
				items, latest, statusCode, err := fetchHubNotifications(lastID, 10)
				if err == nil && statusCode == 200 {
					failStreak = 0
					for _, n := range items {
						if n.ID != "" {
							lastID = n.ID
						}
						if !markNotificationSeen(n.ID) {
							continue
						}
						title := strings.TrimSpace(n.Title)
						if title == "" {
							title = "Homelab Notification"
						}
						level := "info"
						if strings.EqualFold(n.Priority, "high") || strings.EqualFold(n.Priority, "urgent") {
							level = "warning"
						}
						notifyDesktopBalloon(title, strings.TrimSpace(n.Body), level)
						runtimeState.RecordEvent("info", "🔔 แจ้งเตือนจาก Homelab: "+title)
					}
					if latest != "" && lastID == "" {
						lastID = latest
					}
				} else {
					failStreak++
				}
			}

			select {
			case <-stopCh:
				return
			case <-time.After(waitDur):
			}
		}
	}()
}

func minInt(a, b int) int {
	if a < b {
		return a
	}
	return b
}
