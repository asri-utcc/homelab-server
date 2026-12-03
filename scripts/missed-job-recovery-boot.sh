#!/usr/bin/env bash
# Boot wrapper for @reboot crontab entry.
# Kept as a single command token in crontab so Lab Dashboard cron-manager.js
# preserves `@reboot /home/dev/projects/missed-job-recovery-boot.sh` intact in unmanaged lines.
set -u

LOG_DIR="/home/dev/projects/lab-dashboard/cron-logs"
LOG_FILE="${LOG_DIR}/missed_job_recovery.log"
mkdir -p "${LOG_DIR}"

# Initial settle delay after kernel/cron boot before probing network & Agent Hub
sleep 60

exec /usr/bin/python3 /home/dev/projects/missed-job-recovery.py \
  --trigger reboot \
  --wait-ready-sec 180 \
  >> "${LOG_FILE}" 2>&1
