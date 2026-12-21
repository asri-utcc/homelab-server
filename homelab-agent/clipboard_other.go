//go:build !windows

package main

import (
	"bytes"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
)

func getSystemClipboardText() (string, error) {
	var cmd *exec.Cmd
	if runtime.GOOS == "darwin" {
		cmd = exec.Command("pbpaste")
	} else if _, err := exec.LookPath("wl-paste"); err == nil {
		cmd = exec.Command("wl-paste", "--no-newline")
	} else if _, err := exec.LookPath("xclip"); err == nil {
		cmd = exec.Command("xclip", "-selection", "clipboard", "-o")
	} else {
		return "", fmt.Errorf("ระบบนี้ยังไม่มีเครื่องมืออ่าน Clipboard")
	}
	out, err := cmd.Output()
	if err != nil {
		return "", err
	}
	return string(out), nil
}

func setSystemClipboardText(text string) error {
	var cmd *exec.Cmd
	if runtime.GOOS == "darwin" {
		cmd = exec.Command("pbcopy")
	} else if _, err := exec.LookPath("wl-copy"); err == nil {
		cmd = exec.Command("wl-copy")
	} else if _, err := exec.LookPath("xclip"); err == nil {
		cmd = exec.Command("xclip", "-selection", "clipboard")
	} else {
		return fmt.Errorf("ระบบนี้ยังไม่มีเครื่องมือเขียน Clipboard")
	}
	cmd.Stdin = bytes.NewBufferString(text)
	return cmd.Run()
}

func getDefaultDropFolderPath() string {
	if envDir := strings.TrimSpace(os.Getenv("HOMELAB_DROP_DIR")); envDir != "" {
		return envDir
	}
	if h, err := os.UserHomeDir(); err == nil && h != "" {
		return filepath.Join(h, "Desktop", "Homelab Drop")
	}
	return filepath.Join(getDefaultInstallDir(), "Homelab Drop")
}
