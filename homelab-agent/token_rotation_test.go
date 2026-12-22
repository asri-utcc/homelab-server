package main

import (
	"encoding/json"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestSetAgentTokenPersistsAndSticks(t *testing.T) {
	dir := t.TempDir()
	prevCfg := agentCfg
	t.Cleanup(func() { agentCfg = prevCfg })
	agentCfg = AgentConfig{NodeID: "n1", HubURLs: []string{"http://h"}, Token: "old-token-old-token-old-token-old-0"}
	runtimeState.SetInstallDir(dir)

	newTok := strings.Repeat("a1B2-_", 8)
	if err := setAgentToken(newTok); err != nil {
		t.Fatalf("setAgentToken: %v", err)
	}
	if currentToken() != newTok {
		t.Fatalf("currentToken not updated")
	}
	raw, err := os.ReadFile(filepath.Join(dir, "agent-config.json"))
	if err != nil {
		t.Fatal(err)
	}
	var onDisk AgentConfig
	if err := json.Unmarshal(raw, &onDisk); err != nil {
		t.Fatal(err)
	}
	if onDisk.Token != newTok || !onDisk.TokenRotated {
		t.Fatalf("persisted config wrong: %+v", onDisk)
	}

	// A stale --token flag from the original install command must not undo the rotation.
	t.Setenv("HOMELAB_AGENT_TOKEN", "")
	got := loadOrInitConfig(dir, "", "stale-flag-token-stale-flag-token-0000", "")
	if got.Token != newTok {
		t.Fatalf("stale flag overrode rotated token")
	}
}

func TestSetAgentTokenRejectsBadFormat(t *testing.T) {
	prevCfg := agentCfg
	t.Cleanup(func() { agentCfg = prevCfg })
	agentCfg = AgentConfig{Token: "keep-keep-keep-keep-keep-keep-keep-1"}
	runtimeState.SetInstallDir(t.TempDir())
	for _, bad := range []string{"", "short", "has space in it has space in it has space", strings.Repeat("x", 200), "bad/char/bad/char/bad/char/bad/char/bad"} {
		if err := setAgentToken(bad); err == nil {
			t.Fatalf("expected rejection for %q", bad)
		}
	}
	if currentToken() != "keep-keep-keep-keep-keep-keep-keep-1" {
		t.Fatalf("token changed after rejected input")
	}
}

func TestLoadConfigFlagStillWorksBeforeRotation(t *testing.T) {
	dir := t.TempDir()
	t.Setenv("HOMELAB_AGENT_TOKEN", "")
	flagTok := strings.Repeat("f", 40)
	got := loadOrInitConfig(dir, "", flagTok, "")
	if got.Token != flagTok {
		t.Fatalf("flag token ignored for un-rotated config")
	}
}
