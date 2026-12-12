module.exports = {
  apps: [
    {
      name: 'whisper-stt',
      script: 'server.py',
      cwd: '/home/dev/projects/stt-service',
      interpreter: '/home/dev/projects/stt-service/venv/bin/python3',
      instances: 1,
      exec_mode: 'fork',
      autorestart: true,
      max_memory_restart: '2500M',
      watch: false,
      time: true,
      env: {
        MALLOC_ARENA_MAX: '2',
        PYTHONUNBUFFERED: '1',
      },
    },
  ],
};
