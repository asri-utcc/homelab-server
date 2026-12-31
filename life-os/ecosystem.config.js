// PM2 apps for Life OS (start: pm2 start ecosystem.config.js && pm2 save)
module.exports = {
  apps: [
    { name: 'lifeos-bot', script: 'telegram_bot.py', interpreter: '/usr/bin/python3', cwd: __dirname,
      max_memory_restart: '200M', restart_delay: 5000, env: { PYTHONUNBUFFERED: '1' } },
    { name: 'lifeos-camwatch', script: 'camera_watch.py', args: 'loop', interpreter: '/usr/bin/python3', cwd: __dirname,
      max_memory_restart: '200M', restart_delay: 10000, env: { PYTHONUNBUFFERED: '1' } },
  ],
};
