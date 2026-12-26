# Watt Meter (`wattmeter-android`)
Tiny standalone Android app: live watts flowing INTO the battery (`CURRENT_NOW × voltage`), steady-state median/p90/peak verdict, charger-negotiated V/A, graph, and saved per-plug-in sessions (name each charger+cable combo). Foreground service + wake lock so it keeps sampling with screen off.
Build on a Windows worker (never on homelab): see `scripts/build_apk.ps1` (same recipe as `homelab-android`, no tsbridge needed, cache-key `android-gradle-v1`).
