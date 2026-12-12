module.exports = {
  apps: [
    {
      name: 'valoria-rpg',
      script: 'server.js',
      cwd: '/home/dev/projects/valoria-rpg',
      instances: 1,
      exec_mode: 'fork',
      autorestart: true,
      max_memory_restart: '200M',
      env: {
        NODE_ENV: 'production',
        PORT: '8093',
        HOST: '0.0.0.0'
      }
    }
  ]
};
