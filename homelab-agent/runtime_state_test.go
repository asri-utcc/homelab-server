package main

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"
)

func resetGlobalAgentForTest(t *testing.T, hubURL string) {
	t.Helper()
	initHTTPClients()
	runtimeState = newAgentRuntimeState()
	agentCfg = AgentConfig{
		NodeID:  "test-win-node",
		HubURLs: []string{hubURL},
		Token:   "test-token-1234567890",
	}
	endpointMutex.Lock()
	currentEndpoint = ""
	endpointMutex.Unlock()
}

func TestRuntimeStateTransitionsAndPersistence(t *testing.T) {
	tmpDir := t.TempDir()
	st := newAgentRuntimeState()
	st.SetInstallDir(tmpDir)

	if got := st.WorkerState(); got != "offline" {
		t.Fatalf("expected offline initially, got %s", got)
	}

	st.SetHeartbeatSuccess("http://127.0.0.1:8090", 12, "เครื่องเทรด", "เครื่องเทรด", "1.2.0")
	if !st.IsConnected() {
		t.Fatalf("expected connected after heartbeat success")
	}
	if got := st.WorkerState(); got != "idle" {
		t.Fatalf("expected idle when connected with no jobs, got %s", got)
	}
	if got := st.DisplayName(); got != "เครื่องเทรด" {
		t.Fatalf("expected displayName เครื่องเทรด, got %s", got)
	}

	st.StartJob("gjob_1", "whisper-transcribe", "generic", "starting", true)
	if got := st.WorkerState(); got != "running" {
		t.Fatalf("expected running with active job, got %s", got)
	}
	st.UpdateJob("gjob_1", "running", 55.5, "transcribing")
	active := st.ActiveJobs()
	if len(active) != 1 || active[0].Progress != 55.5 || !active[0].Cancellable {
		t.Fatalf("unexpected active jobs: %+v", active)
	}

	// Pause takes precedence over running
	st.SetPaused(true, true)
	if got := st.WorkerState(); got != "paused" {
		t.Fatalf("expected paused when SetPaused(true), got %s", got)
	}
	if _, err := os.Stat(filepath.Join(tmpDir, "agent-state.json")); err != nil {
		t.Fatalf("expected persisted agent-state.json: %v", err)
	}

	// Reload persisted paused state into a fresh runtime state
	st2 := newAgentRuntimeState()
	st2.SetInstallDir(tmpDir)
	if !st2.IsPaused() {
		t.Fatalf("expected reloaded runtime state to preserve paused=true")
	}

	// Finish job and unpause -> idle
	st.FinishJob("gjob_1", "completed", "done")
	if len(st.ActiveJobs()) != 0 {
		t.Fatalf("expected 0 active jobs after finish")
	}
	recent := st.RecentJobs()
	if len(recent) != 1 || recent[0].Status != "completed" || recent[0].Progress != 100 {
		t.Fatalf("unexpected recent jobs: %+v", recent)
	}

	st.SetPaused(false, true)
	if got := st.WorkerState(); got != "idle" {
		t.Fatalf("expected idle after resume, got %s", got)
	}

	st.SetHeartbeatError("dial tcp timeout")
	if got := st.WorkerState(); got != "offline" {
		t.Fatalf("expected offline after heartbeat error, got %s", got)
	}
}

func TestVerifyWithHubSelfStatusAndFallback(t *testing.T) {
	// Case 1: Hub supports GET /api/agent-hub/agent/self-status
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("X-Agent-Token") != "test-token-1234567890" {
			w.WriteHeader(http.StatusUnauthorized)
			return
		}
		if r.URL.Path == "/api/agent-hub/agent/self-status" {
			_ = json.NewEncoder(w).Encode(map[string]interface{}{
				"ok":                true,
				"registered":        true,
				"online":            true,
				"paused":            false,
				"workerState":       "idle",
				"alias":             "asridaytrade",
				"displayName":       "เครื่องเทรด",
				"lastSeenAt":        "2026-11-28T00:00:00Z",
				"ageMs":             1500,
				"longPollConnected": true,
				"activeJobs":        0,
				"maxJobs":           2,
				"currentJobs":       []interface{}{},
				"recentJobs":        []interface{}{},
				"hub": map[string]interface{}{
					"serverTime":   "2026-11-28T00:00:01Z",
					"agentVersion": "1.2.0",
					"totalNodes":   3,
					"onlineNodes":  2,
				},
			})
			return
		}
		w.WriteHeader(http.StatusNotFound)
	}))
	defer srv.Close()

	resetGlobalAgentForTest(t, srv.URL)
	res := runtimeState.VerifyWithHub()
	if !res.OK || !res.Reachable || !res.ServerOnline || !res.Registered {
		t.Fatalf("expected online self-status result, got %+v", res)
	}
	if res.ServerWorkerState != "idle" || res.HubOnlineNodes != 2 || res.HubTotalNodes != 3 {
		t.Fatalf("unexpected self-status fields: %+v", res)
	}
	if res.ServerAgeMs == nil || *res.ServerAgeMs != 1500 {
		t.Fatalf("expected serverAgeMs=1500, got %+v", res.ServerAgeMs)
	}

	// Case 2: Older Hub returns 404 on self-status -> automatic fallback to heartbeat
	oldSrv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/api/agent-hub/agent/self-status" {
			w.WriteHeader(http.StatusNotFound)
			return
		}
		if r.URL.Path == "/api/agent-hub/agent/heartbeat" && r.Method == http.MethodPost {
			_ = json.NewEncoder(w).Encode(map[string]interface{}{
				"ok":         true,
				"nodeId":     "test-win-node",
				"serverTime": "2026-11-28T00:00:02Z",
				"commands":   []interface{}{},
			})
			return
		}
		w.WriteHeader(http.StatusNotFound)
	}))
	defer oldSrv.Close()

	resetGlobalAgentForTest(t, oldSrv.URL)
	fb := runtimeState.VerifyWithHub()
	if !fb.OK || !fb.Reachable || !fb.ServerOnline || !fb.FallbackUsed {
		t.Fatalf("expected fallback verification to succeed, got %+v", fb)
	}
}

func TestLocalUIEndpoints(t *testing.T) {
	mockHub := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/api/agent-hub/agent/heartbeat" {
			_ = json.NewEncoder(w).Encode(map[string]interface{}{
				"ok":          true,
				"displayName": "MyPC",
				"workerState": "idle",
				"commands":    []interface{}{},
			})
			return
		}
		if r.URL.Path == "/api/agent-hub/agent/self-status" {
			_ = json.NewEncoder(w).Encode(map[string]interface{}{
				"ok":          true,
				"registered":  true,
				"online":      true,
				"workerState": "idle",
				"displayName": "MyPC",
				"hub": map[string]interface{}{
					"agentVersion": "1.2.0",
					"totalNodes":   1,
					"onlineNodes":  1,
				},
			})
			return
		}
		w.WriteHeader(http.StatusNotFound)
	}))
	defer mockHub.Close()

	resetGlobalAgentForTest(t, mockHub.URL)
	runtimeState.SetInstallDir(t.TempDir())
	mux := buildLocalUIMux(nil)

	// GET / returns HTML
	req := httptest.NewRequest(http.MethodGet, "/", nil)
	rec := httptest.NewRecorder()
	mux.ServeHTTP(rec, req)
	if rec.Code != 200 || !strings.Contains(rec.Body.String(), "Homelab Worker Agent") {
		t.Fatalf("unexpected GET / response: code=%d", rec.Code)
	}

	// GET /api/status
	req = httptest.NewRequest(http.MethodGet, "/api/status", nil)
	rec = httptest.NewRecorder()
	mux.ServeHTTP(rec, req)
	if rec.Code != 200 {
		t.Fatalf("expected 200 on /api/status, got %d", rec.Code)
	}

	// POST /api/pause
	req = httptest.NewRequest(http.MethodPost, "/api/pause", bytes.NewBufferString(`{"paused":true}`))
	rec = httptest.NewRecorder()
	mux.ServeHTTP(rec, req)
	if rec.Code != 200 || !runtimeState.IsPaused() {
		t.Fatalf("expected pause to succeed, code=%d paused=%v", rec.Code, runtimeState.IsPaused())
	}

	// POST /api/check-hub
	req = httptest.NewRequest(http.MethodPost, "/api/check-hub", nil)
	rec = httptest.NewRecorder()
	mux.ServeHTTP(rec, req)
	if rec.Code != 200 {
		t.Fatalf("expected 200 on /api/check-hub, got %d", rec.Code)
	}
	var out map[string]interface{}
	if err := json.Unmarshal(rec.Body.Bytes(), &out); err != nil {
		t.Fatalf("invalid json: %v", err)
	}
	sc, _ := out["selfCheck"].(map[string]interface{})
	if sc == nil || sc["serverOnline"] != true {
		t.Fatalf("expected selfCheck.serverOnline=true, got %+v", out)
	}
}

func TestBuildLiveMetricsEmptyCurrentJobsJSON(t *testing.T) {
	resetGlobalAgentForTest(t, "http://127.0.0.1:1")

	metrics := buildLiveMetrics()
	if metrics.CurrentJobs == nil {
		t.Fatalf("expected CurrentJobs to be non-nil empty slice when idle")
	}

	raw, err := json.Marshal(metrics)
	if err != nil {
		t.Fatalf("json.Marshal(buildLiveMetrics()) failed: %v", err)
	}
	if !strings.Contains(string(raw), `"currentJobs":[]`) {
		t.Fatalf("expected JSON to contain \"currentJobs\":[], got: %s", string(raw))
	}
}

func TestVerifyWithHubFallbackConcurrentNoDeadlock(t *testing.T) {
	oldSrv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/api/agent-hub/agent/self-status" {
			w.WriteHeader(http.StatusNotFound)
			return
		}
		if r.URL.Path == "/api/agent-hub/agent/heartbeat" && r.Method == http.MethodPost {
			_ = json.NewEncoder(w).Encode(map[string]interface{}{
				"ok":          true,
				"nodeId":      "test-win-node",
				"displayName": "ConcurrentPC",
				"alias":       "concurrent-pc",
				"serverTime":  "2026-11-28T00:00:02Z",
				"commands":    []interface{}{},
			})
			return
		}
		w.WriteHeader(http.StatusNotFound)
	}))
	defer oldSrv.Close()

	resetGlobalAgentForTest(t, oldSrv.URL)

	var wg sync.WaitGroup
	done := make(chan struct{})

	// Writers continuously acquiring s.mu.Lock() via SetHeartbeatSuccess
	for w := 0; w < 4; w++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			for i := 0; i < 40; i++ {
				runtimeState.SetHeartbeatSuccess(oldSrv.URL, 5, "concurrent-pc", "ConcurrentPC", "1.2.0")
				runtimeState.SetLongPollConnected(i%2 == 0)
			}
		}()
	}

	// Readers calling VerifyWithHub() (fallback path) and buildLiveMetrics() concurrently
	for r := 0; r < 4; r++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			for i := 0; i < 15; i++ {
				res := runtimeState.VerifyWithHub()
				if !res.OK || !res.FallbackUsed {
					t.Errorf("expected fallback VerifyWithHub OK, got %+v", res)
				}
				_ = buildLiveMetrics()
			}
		}()
	}

	go func() {
		wg.Wait()
		close(done)
	}()

	select {
	case <-done:
	case <-time.After(10 * time.Second):
		t.Fatalf("deadlock detected during concurrent VerifyWithHub fallback + SetHeartbeatSuccess")
	}
}

func TestSanitizeHistoryText(t *testing.T) {
	in := `curl -H "Authorization: Bearer supersecret_abc123" "https://example.com?token=tok_xyz999&api_key=key_777" password="my secret pass" secret=shhh`
	got := sanitizeHistoryText(in, 400)
	for _, forbidden := range []string{"supersecret_abc123", "tok_xyz999", "key_777", "my secret pass", "shhh"} {
		if strings.Contains(got, forbidden) {
			t.Fatalf("expected secret %q to be redacted, got: %s", forbidden, got)
		}
	}
	if !strings.Contains(got, "[REDACTED]") {
		t.Fatalf("expected [REDACTED] marker in sanitized text, got: %s", got)
	}
}

func TestJobHistoryPersistenceMergeQueryAndClear(t *testing.T) {
	tmpDir := t.TempDir()
	st := newAgentRuntimeState()
	st.SetInstallDir(tmpDir)

	st.StartJob("job_rem_1", "NewsClip · out.mp4", "remotion", "rendering", false)
	st.SetJobMeta("job_rem_1", "render.remotion", "StudioEngine -> out.mp4 token=secret123")
	ec0 := 0
	st.FinishJobWithDetails("job_rem_1", "completed", "done", &ec0, "Rendered 120 frames", "")

	now := time.Now()
	ec1 := 2
	st.RecordStandaloneCommand("cmd_exec_1", "exec", "python train.py", "exec", "python train.py --api_key=abc", "failed", "exitCode=2", &ec1, "line1\nline2", "RuntimeError: boom", now.Add(-2*time.Second), now)

	// Verify file exists and survives reload
	histPath := filepath.Join(tmpDir, "job-history.json")
	if _, err := os.Stat(histPath); err != nil {
		t.Fatalf("expected job-history.json to be created: %v", err)
	}
	st2 := newAgentRuntimeState()
	st2.SetInstallDir(tmpDir)
	reloaded := st2.RecentJobs()
	if len(reloaded) != 2 {
		t.Fatalf("expected 2 reloaded jobs, got %d", len(reloaded))
	}
	if strings.Contains(reloaded[0].Command, "abc") || strings.Contains(reloaded[1].Command, "secret123") {
		t.Fatalf("expected persisted commands to be sanitized: %+v", reloaded)
	}

	// Merge from hub: one existing (job_rem_1) and one new (hub_job_2)
	merged := st2.MergeHubRecentJobs([]map[string]interface{}{
		{
			"jobId":      "job_rem_1",
			"name":       "HubNameShouldNotOverwrite",
			"kind":       "remotion",
			"action":     "render.remotion",
			"status":     "completed",
			"finishedAt": now.Add(-10 * time.Second).UTC().Format(time.RFC3339),
		},
		{
			"jobId":         "hub_job_2",
			"name":          "blender_cube.glb",
			"kind":          "blender-3d",
			"action":        "render.blender",
			"command":       "blender -b scene.blend",
			"status":        "completed",
			"finishedAt":    now.Add(-5 * time.Second).UTC().Format(time.RFC3339),
			"durationMs":    4200,
		},
	})
	if merged != 2 {
		t.Fatalf("expected merged=2, got %d", merged)
	}

	all, stats := st2.QueryHistory("all", "all", "", 0)
	if len(all) != 3 || stats["total"] != 3 || stats["completed"] != 2 || stats["failed"] != 1 {
		t.Fatalf("unexpected query/stats: len=%d stats=%+v", len(all), stats)
	}
	var foundRem, foundHub bool
	for _, j := range all {
		if j.JobID == "job_rem_1" {
			foundRem = true
			if j.Source != "merged" || j.Name != "NewsClip · out.mp4" {
				t.Fatalf("expected job_rem_1 to keep local name and source=merged, got %+v", j)
			}
		}
		if j.JobID == "hub_job_2" {
			foundHub = true
			if j.Source != "hub" {
				t.Fatalf("expected hub_job_2 source=hub, got %+v", j)
			}
		}
	}
	if !foundRem || !foundHub {
		t.Fatalf("missing expected merged jobs")
	}

	// Filter by kind and query
	execJobs, _ := st2.QueryHistory("exec", "failed", "train.py", 10)
	if len(execJobs) != 1 || execJobs[0].JobID != "cmd_exec_1" {
		t.Fatalf("unexpected filtered exec jobs: %+v", execJobs)
	}

	// ClearHistory
	st2.ClearHistory()
	afterClear, afterStats := st2.QueryHistory("all", "all", "", 0)
	if len(afterClear) != 0 || afterStats["total"] != 0 {
		t.Fatalf("expected empty history after ClearHistory, got len=%d stats=%+v", len(afterClear), afterStats)
	}
}

func TestSyncHistoryFromHubAndFallback(t *testing.T) {
	// Case 1: Hub supports /api/agent-hub/agent/history
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/api/agent-hub/agent/history" {
			_ = json.NewEncoder(w).Encode(map[string]interface{}{
				"ok": true,
				"jobs": []map[string]interface{}{
					{
						"jobId":      "hist_1",
						"name":       "ff_clip.mp4",
						"kind":       "ffmpeg",
						"action":     "render.ffmpeg",
						"status":     "completed",
						"finishedAt": time.Now().UTC().Format(time.RFC3339),
					},
				},
			})
			return
		}
		w.WriteHeader(http.StatusNotFound)
	}))
	defer srv.Close()

	resetGlobalAgentForTest(t, srv.URL)
	runtimeState.SetInstallDir(t.TempDir())
	n, err := runtimeState.SyncHistoryFromHub(50)
	if err != nil || n != 1 {
		t.Fatalf("expected SyncHistoryFromHub=1 without error, got n=%d err=%v", n, err)
	}
	if jobs := runtimeState.RecentJobs(); len(jobs) != 1 || jobs[0].JobID != "hist_1" {
		t.Fatalf("unexpected synced jobs: %+v", jobs)
	}

	// Case 2: Older Hub returns 404 on /history -> fallback to /self-status recentJobs
	fbSrv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/api/agent-hub/agent/history" {
			w.WriteHeader(http.StatusNotFound)
			return
		}
		if r.URL.Path == "/api/agent-hub/agent/self-status" {
			_ = json.NewEncoder(w).Encode(map[string]interface{}{
				"ok":         true,
				"registered": true,
				"online":     true,
				"recentJobs": []map[string]interface{}{
					{
						"jobId":      "ss_1",
						"name":       "self_status_job",
						"kind":       "generic",
						"status":     "completed",
						"finishedAt": time.Now().UTC().Format(time.RFC3339),
					},
				},
			})
			return
		}
		w.WriteHeader(http.StatusNotFound)
	}))
	defer fbSrv.Close()

	resetGlobalAgentForTest(t, fbSrv.URL)
	runtimeState.SetInstallDir(t.TempDir())
	n, err = runtimeState.SyncHistoryFromHub(50)
	if err != nil || n != 1 {
		t.Fatalf("expected fallback SyncHistoryFromHub=1, got n=%d err=%v", n, err)
	}
	if jobs := runtimeState.RecentJobs(); len(jobs) != 1 || jobs[0].JobID != "ss_1" {
		t.Fatalf("unexpected fallback synced jobs: %+v", jobs)
	}
}

func TestLocalUIHistoryEndpoints(t *testing.T) {
	mockHub := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/api/agent-hub/agent/history" {
			_ = json.NewEncoder(w).Encode(map[string]interface{}{
				"ok": true,
				"jobs": []map[string]interface{}{
					{
						"jobId":      "ui_sync_1",
						"name":       "synced_from_hub",
						"kind":       "remotion",
						"status":     "completed",
						"finishedAt": time.Now().UTC().Format(time.RFC3339),
					},
				},
			})
			return
		}
		w.WriteHeader(http.StatusNotFound)
	}))
	defer mockHub.Close()

	resetGlobalAgentForTest(t, mockHub.URL)
	runtimeState.SetInstallDir(t.TempDir())
	runtimeState.RecordStandaloneCommand("ui_local_1", "exec", "echo hi", "exec", "echo hi", "completed", "ok", nil, "hi", "", time.Now(), time.Now())

	mux := buildLocalUIMux(nil)

	// POST /api/history/sync
	req := httptest.NewRequest(http.MethodPost, "/api/history/sync", nil)
	rec := httptest.NewRecorder()
	mux.ServeHTTP(rec, req)
	if rec.Code != 200 {
		t.Fatalf("expected 200 on /api/history/sync, got %d", rec.Code)
	}

	// GET /api/history with filter
	req = httptest.NewRequest(http.MethodGet, "/api/history?kind=remotion&q=synced", nil)
	rec = httptest.NewRecorder()
	mux.ServeHTTP(rec, req)
	if rec.Code != 200 {
		t.Fatalf("expected 200 on /api/history, got %d", rec.Code)
	}
	var histResp struct {
		OK    bool         `json:"ok"`
		Jobs  []TrackedJob `json:"jobs"`
		Stats map[string]int `json:"stats"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &histResp); err != nil {
		t.Fatalf("invalid JSON from /api/history: %v", err)
	}
	if !histResp.OK || len(histResp.Jobs) != 1 || histResp.Jobs[0].JobID != "ui_sync_1" || histResp.Stats["total"] != 2 {
		t.Fatalf("unexpected /api/history response: %+v", histResp)
	}

	// POST /api/history/clear
	req = httptest.NewRequest(http.MethodPost, "/api/history/clear", nil)
	rec = httptest.NewRecorder()
	mux.ServeHTTP(rec, req)
	if rec.Code != 200 || len(runtimeState.RecentJobs()) != 0 {
		t.Fatalf("expected /api/history/clear to empty jobs, code=%d len=%d", rec.Code, len(runtimeState.RecentJobs()))
	}
}
