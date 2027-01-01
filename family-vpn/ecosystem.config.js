// PM2 app for Family VPN control plane (start: pm2 start ecosystem.config.js && pm2 save)
module.exports = {
  apps: [
    { name: 'family-vpn', script: 'server.js', cwd: __dirname, max_memory_restart: '150M', restart_delay: 3000,
      env: { NODE_ENV: 'production' } },
  ],
};
