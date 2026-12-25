module.exports = {
  apps: [
    {
      name: 'iron-dominion',
      script: 'server.js',
      cwd: '/home/dev/projects/iron-dominion',
      instances: 1,
      exec_mode: 'fork',
      autorestart: true,
      max_memory_restart: '200M',
      env: {
        NODE_ENV: 'production',
        PORT: '8092',
        HOST: '0.0.0.0'
      }
    }
  ]
};
