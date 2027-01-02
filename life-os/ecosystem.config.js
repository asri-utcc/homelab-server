// PM2 apps for Life OS (start: pm2 start ecosystem.config.js && pm2 save)
module.exports = {
  apps: [
    { name: 'lifeos-bot', script: 'telegram_bot.py', interpreter: '/usr/bin/python3', cwd: __dirname,
      max_memory_restart: '200M', restart_delay: 5000, env: { PYTHONUNBUFFERED: '1' } },
    { name: 'lifeos-camwatch', script: 'camera_watch.py', args: 'loop', interpreter: '/usr/bin/python3', cwd: __dirname,
      max_memory_restart: '200M', restart_delay: 10000, env: { PYTHONUNBUFFERED: '1' } },
    // web app /people/ (Caddy → 172.17.0.1:8114, dashboard login). Face jobs still run on workers.
    { name: 'lifeos-web', script: 'lifeos_web.py', interpreter: '/usr/bin/python3', cwd: __dirname,
      max_memory_restart: '200M', restart_delay: 5000, env: { PYTHONUNBUFFERED: '1' } },
    // go2rtc v1.11.0 for camwatch Xiaomi P2P frames. Inline JSON config on purpose: with no config file,
    // runtime PUT /api/streams (one-shot camera keys) is never persisted to disk. Loopback API only;
    // cameras answer from random UDP ports → ufw allows UDP from each camera IP.
    { name: 'go2rtc', script: '/home/dev/.local/share/go2rtc/go2rtc', interpreter: 'none', cwd: __dirname,
      args: ['-config', '{"api":{"listen":"127.0.0.1:1984"},"rtsp":{"listen":""},"webrtc":{"listen":""},' +
             '"srtp":{"listen":""},"log":{"level":"warn"}}'],
      max_memory_restart: '200M', restart_delay: 5000 },
  ],
};
