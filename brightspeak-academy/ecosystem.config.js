module.exports = {
  apps: [
    {
      name: 'brightspeak-academy',
      script: 'server.js',
      cwd: '/home/dev/projects/brightspeak-academy',
      instances: 1,
      exec_mode: 'fork',
      autorestart: true,
      max_memory_restart: '350M',
      env: {
        NODE_ENV: 'production',
        PORT: '8094'
      }
    }
  ]
};
