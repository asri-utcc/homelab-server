//go:build windows

package main

import (
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"unicode/utf16"
	"unsafe"
)

var (
	procOpenClipboard              = user32.NewProc("OpenClipboard")
	procCloseClipboard             = user32.NewProc("CloseClipboard")
	procEmptyClipboard             = user32.NewProc("EmptyClipboard")
	procGetClipboardData           = user32.NewProc("GetClipboardData")
	procSetClipboardData           = user32.NewProc("SetClipboardData")
	procIsClipboardFormatAvailable = user32.NewProc("IsClipboardFormatAvailable")
	procGlobalAlloc                = kernel32.NewProc("GlobalAlloc")
	procGlobalLock                 = kernel32.NewProc("GlobalLock")
	procGlobalUnlock               = kernel32.NewProc("GlobalUnlock")
	procGlobalFree                 = kernel32.NewProc("GlobalFree")
	procGlobalSize                 = kernel32.NewProc("GlobalSize")
	procRtlMoveMemory              = kernel32.NewProc("RtlMoveMemory")
	procLstrlenW                   = kernel32.NewProc("lstrlenW")
)

const (
	cfUnicodeText = 13
	gmemMoveable  = 0x0002
)

func getSystemClipboardText() (string, error) {
	avail, _, _ := procIsClipboardFormatAvailable.Call(cfUnicodeText)
	if avail == 0 {
		return "", fmt.Errorf("ไม่มีข้อความใน Clipboard")
	}
	ok, _, err := procOpenClipboard.Call(0)
	if ok == 0 {
		return "", fmt.Errorf("เปิด Clipboard ไม่สำเร็จ: %v", err)
	}
	defer procCloseClipboard.Call()

	hMem, _, err := procGetClipboardData.Call(cfUnicodeText)
	if hMem == 0 {
		return "", fmt.Errorf("อ่านข้อมูล Clipboard ไม่สำเร็จ: %v", err)
	}
	sizeBytes, _, _ := procGlobalSize.Call(hMem)
	if sizeBytes == 0 {
		return "", nil
	}

	ptr, _, err := procGlobalLock.Call(hMem)
	if ptr == 0 {
		return "", fmt.Errorf("ล็อกหน่วยความจำ Clipboard ไม่สำเร็จ: %v", err)
	}
	defer procGlobalUnlock.Call(hMem)

	nUnits, _, _ := procLstrlenW.Call(ptr)
	if nUnits == 0 {
		return "", nil
	}
	const maxUnits = 256 * 1024
	if nUnits > maxUnits {
		nUnits = maxUnits
	}
	if maxFromSize := sizeBytes / 2; maxFromSize > 0 && nUnits > maxFromSize {
		nUnits = maxFromSize
	}

	buf := make([]uint16, nUnits)
	procRtlMoveMemory.Call(
		uintptr(unsafe.Pointer(&buf[0])),
		ptr,
		nUnits*2,
	)
	return string(utf16.Decode(buf)), nil
}

func setSystemClipboardText(text string) error {
	u16 := utf16.Encode([]rune(text))
	u16 = append(u16, 0)
	byteLen := uintptr(len(u16) * 2)

	hMem, _, err := procGlobalAlloc.Call(gmemMoveable, byteLen)
	if hMem == 0 {
		return fmt.Errorf("จองหน่วยความจำ Clipboard ไม่สำเร็จ: %v", err)
	}

	ptr, _, err := procGlobalLock.Call(hMem)
	if ptr == 0 {
		procGlobalFree.Call(hMem)
		return fmt.Errorf("ล็อกหน่วยความจำ Clipboard ไม่สำเร็จ: %v", err)
	}
	procRtlMoveMemory.Call(
		ptr,
		uintptr(unsafe.Pointer(&u16[0])),
		byteLen,
	)
	procGlobalUnlock.Call(hMem)

	ok, _, err := procOpenClipboard.Call(0)
	if ok == 0 {
		procGlobalFree.Call(hMem)
		return fmt.Errorf("เปิด Clipboard ไม่สำเร็จ: %v", err)
	}
	defer procCloseClipboard.Call()

	procEmptyClipboard.Call()
	res, _, err := procSetClipboardData.Call(cfUnicodeText, hMem)
	if res == 0 {
		procGlobalFree.Call(hMem)
		return fmt.Errorf("เขียน Clipboard ไม่สำเร็จ: %v", err)
	}
	// Ownership of hMem transfers to Windows on success — do not call GlobalFree.
	return nil
}

func getDefaultDropFolderPath() string {
	if envDir := strings.TrimSpace(os.Getenv("HOMELAB_DROP_DIR")); envDir != "" {
		return envDir
	}
	userProfile := strings.TrimSpace(os.Getenv("USERPROFILE"))
	if userProfile == "" {
		if h, err := os.UserHomeDir(); err == nil {
			userProfile = h
		}
	}
	candidates := []string{}
	if oneDrive := strings.TrimSpace(os.Getenv("OneDrive")); oneDrive != "" {
		candidates = append(candidates, filepath.Join(oneDrive, "Desktop"))
	}
	if userProfile != "" {
		candidates = append(candidates, filepath.Join(userProfile, "Desktop"))
	}
	for _, desktop := range candidates {
		if st, err := os.Stat(desktop); err == nil && st.IsDir() {
			return filepath.Join(desktop, "Homelab Drop")
		}
	}
	if userProfile != "" {
		return filepath.Join(userProfile, "Desktop", "Homelab Drop")
	}
	return filepath.Join(getDefaultInstallDir(), "Homelab Drop")
}
