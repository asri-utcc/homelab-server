module.exports = {
    apps: [{
        name: 'ai-gateway',
        script: 'server.js',
        cwd: '/home/dev/projects/api-gateway',
        node_args: '--disable-warning=ExperimentalWarning',
        max_memory_restart: '300M',
        kill_timeout: 5000,
        env: {
            NODE_ENV: 'production',
            GATEWAY_PORT: '8097',
            GATEWAY_ADMIN_PORT: '8098',
            GATEWAY_HOSTS: '127.0.0.1,172.17.0.1',
            GATEWAY_DASHBOARD_URL: 'http://172.17.0.1:8090'
        }
    }]
};
