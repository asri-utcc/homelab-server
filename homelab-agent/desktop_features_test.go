package main

import (
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func TestNextDropRetryDelay(t *testing.T) {
	cases := []struct {
		fail int
		want time.Duration
	}{
		{1, 15 * time.Second},
		{2, 30 * time.Second},
		{3, 1 * time.Minute},
		{4, 2 * time.Minute},
		{5, 5 * time.Minute},
		{6, 10 * time.Minute},
		{50, 10 * time.Minute},
	}
	for _, tc := range cases {
		if got := nextDropRetryDelay(tc.fail); got != tc.want {
			t.Fatalf("nextDropRetryDelay(%d) = %v, want %v", tc.fail, got, tc.want)
		}
	}
}

func TestShouldIgnoreDropFile(t *testing.T) {
	ignored := []string{"", ".hidden", "~$report.docx", "desktop.ini", "Thumbs.db", "Uploaded", "video.crdownload", "foo.part", "bar.tmp"}
	for _, name := range ignored {
		if !shouldIgnoreDropFile(name) {
			t.Fatalf("expected %q to be ignored", name)
		}
	}
	allowed := []string{"invoice.pdf", "photo.png", "notes.txt", "clip.mp4"}
	for _, name := range allowed {
		if shouldIgnoreDropFile(name) {
			t.Fatalf("expected %q to be allowed", name)
		}
	}
}

func TestArchiveUploadedDropFile(t *testing.T) {
	dir := t.TempDir()
	f1 := filepath.Join(dir, "sample.txt")
	if err := os.WriteFile(f1, []byte("hello-1"), 0644); err != nil {
		t.Fatal(err)
	}
	dst1, err := archiveUploadedDropFile(dir, f1)
	if err != nil {
		t.Fatalf("archive 1 failed: %v", err)
	}
	if _, err := os.Stat(f1); !os.IsNotExist(err) {
		t.Fatalf("expected original file moved away")
	}
	if data, err := os.ReadFile(dst1); err != nil || string(data) != "hello-1" {
		t.Fatalf("archived content mismatch: %q %v", string(data), err)
	}

	// Second file with same name should deduplicate cleanly
	f2 := filepath.Join(dir, "sample.txt")
	if err := os.WriteFile(f2, []byte("hello-2"), 0644); err != nil {
		t.Fatal(err)
	}
	dst2, err := archiveUploadedDropFile(dir, f2)
	if err != nil {
		t.Fatalf("archive 2 failed: %v", err)
	}
	if dst2 == dst1 {
		t.Fatalf("expected deduplicated destination path, got same %q", dst2)
	}
}

func TestDesktopPrefsPersistence(t *testing.T) {
	dir := t.TempDir()
	st := newAgentRuntimeState()
	st.SetInstallDir(dir)

	def := st.DesktopPrefs()
	if def.OpenDashboardOnStartup {
		t.Fatalf("expected OpenDashboardOnStartup default false")
	}
	if !def.NotificationsEnabled || !def.DropFolderEnabled {
		t.Fatalf("expected NotificationsEnabled and DropFolderEnabled default true")
	}

	st.UpdateDesktopPrefs(func(p *DesktopPrefs) {
		p.OpenDashboardOnStartup = true
		p.NotificationsEnabled = false
	})

	// Reload in fresh state
	st2 := newAgentRuntimeState()
	st2.SetInstallDir(dir)
	loaded := st2.DesktopPrefs()
	if !loaded.OpenDashboardOnStartup || loaded.NotificationsEnabled {
		t.Fatalf("unexpected reloaded prefs: %+v", loaded)
	}
}

func TestDashboardWebURL(t *testing.T) {
	t.Setenv("HOMELAB_DASHBOARD_URL", "https://example.ts.net/")
	if got := dashboardWebURL("/health"); got != "https://example.ts.net/health" {
		t.Fatalf("got %q", got)
	}
	if got := dashboardWebURL("/"); got != "https://example.ts.net/" {
		t.Fatalf("got %q", got)
	}
	if got := dashboardWebURL("map"); got != "https://example.ts.net/map" {
		t.Fatalf("got %q", got)
	}
}

func TestBuildAppLaunchArgs(t *testing.T) {
	t.Setenv("HOMELAB_TAILNET_IP", "")
	got := buildAppLaunchArgs("https://homelab.tail285279.ts.net/health", `C:\p`, "--window-size=500,790")
	want := []string{
		`--user-data-dir=C:\p`, "--no-first-run", "--no-default-browser-check",
		"--test-type", "--disable-sync", "--disable-signin-promo",
		"--disable-features=msImplicitSignin,msEdgeImplicitSignin,EdgeImplicitSignin",
		"--host-resolver-rules=MAP homelab.tail285279.ts.net 100.93.214.79",
		"--app=https://homelab.tail285279.ts.net/health", "--window-size=500,790",
	}
	if strings.Join(got, "\n") != strings.Join(want, "\n") {
		t.Fatalf("got %q want %q", got, want)
	}

	// Local status UI and foreign hosts never get a resolver rule.
	for _, u := range []string{"http://127.0.0.1:8787/", "https://example.com/"} {
		for _, a := range buildAppLaunchArgs(u, `C:\p`) {
			if strings.HasPrefix(a, "--host-resolver-rules=") {
				t.Fatalf("unexpected resolver rule for %s: %q", u, a)
			}
		}
	}

	// Without a profile dir we fall back to a plain app window.
	if got := buildAppLaunchArgs("https://homelab.tail285279.ts.net/", ""); len(got) != 1 || got[0] != "--app=https://homelab.tail285279.ts.net/" {
		t.Fatalf("got %q", got)
	}

	t.Setenv("HOMELAB_TAILNET_IP", "100.1.2.3")
	if r := appHostResolverRule("https://homelab.tail285279.ts.net/"); r != "--host-resolver-rules=MAP homelab.tail285279.ts.net 100.1.2.3" {
		t.Fatalf("override: %q", r)
	}
	for _, bad := range []string{"off", "not-an-ip"} {
		t.Setenv("HOMELAB_TAILNET_IP", bad)
		if r := appHostResolverRule("https://homelab.tail285279.ts.net/"); r != "" {
			t.Fatalf("%q should disable the rule, got %q", bad, r)
		}
	}
}

func TestUploadFileToHubInboxAndNotifications(t *testing.T) {
	var gotToken, gotNode, gotFilename string
	var gotBody []byte

	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/api/agent-hub/agent/inbox":
			gotToken = r.Header.Get("X-Agent-Token")
			gotNode = r.Header.Get("X-Agent-Node")
			gotFilename = r.URL.Query().Get("filename")
			gotBody, _ = io.ReadAll(r.Body)
			w.Header().Set("Content-Type", "application/json")
			_ = json.NewEncoder(w).Encode(map[string]interface{}{
				"ok": true,
				"item": map[string]interface{}{
					"id":          "inb_test123",
					"filename":    gotFilename,
					"size":        len(gotBody),
					"downloadUrl": "/api/agent-hub/inbox/inb_test123/download",
				},
			})
		case "/api/agent-hub/agent/notifications":
			w.Header().Set("Content-Type", "application/json")
			_ = json.NewEncoder(w).Encode(map[string]interface{}{
				"ok":       true,
				"latestId": "notif_2",
				"notifications": []map[string]interface{}{
					{"id": "notif_2", "title": "Test Alert", "body": "Hello PC", "priority": "normal"},
				},
			})
		default:
			http.NotFound(w, r)
		}
	}))
	defer srv.Close()

	origCfg := agentCfg
	origHTTP := httpClient
	origTransfer := transferClient
	httpClient = srv.Client()
	transferClient = srv.Client()
	endpointMutex.Lock()
	origEP := currentEndpoint
	currentEndpoint = srv.URL
	endpointMutex.Unlock()
	agentCfg = AgentConfig{
		NodeID:  "test-win-pc",
		Token:   "test-secret-token",
		HubURLs: []string{srv.URL},
	}
	defer func() {
		agentCfg = origCfg
		httpClient = origHTTP
		transferClient = origTransfer
		endpointMutex.Lock()
		currentEndpoint = origEP
		endpointMutex.Unlock()
	}()

	tmp := filepath.Join(t.TempDir(), "receipt.pdf")
	if err := os.WriteFile(tmp, []byte("%PDF-1.4 sample"), 0644); err != nil {
		t.Fatal(err)
	}

	rec, err := uploadFileToHubInbox(tmp)
	if err != nil {
		t.Fatalf("uploadFileToHubInbox failed: %v", err)
	}
	if gotToken != "test-secret-token" || gotNode != "test-win-pc" || gotFilename != "receipt.pdf" {
		t.Fatalf("unexpected headers/query: token=%q node=%q filename=%q", gotToken, gotNode, gotFilename)
	}
	if string(gotBody) != "%PDF-1.4 sample" || rec.ID != "inb_test123" {
		t.Fatalf("unexpected body/record: %q %+v", string(gotBody), rec)
	}

	items, latest, statusCode, err := fetchHubNotifications("notif_1", 10)
	if err != nil || statusCode != 200 || latest != "notif_2" || len(items) != 1 {
		t.Fatalf("fetchHubNotifications unexpected: len=%d latest=%q code=%d err=%v", len(items), latest, statusCode, err)
	}
}
