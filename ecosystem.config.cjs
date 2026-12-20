module.exports = {
  apps: [
    {
      name: 'chit-backend',
      cwd: __dirname,
      script: 'dist/server.js',
      instances: 1,
      exec_mode: 'fork',
      env: {
        NODE_ENV: 'production',
        // Sockets are served by chit-realtime; the API only publishes via Redis.
        REALTIME_MODE: 'external',
      },
      max_memory_restart: '512M',
      time: true,
      error_file: 'logs/pm2-error.log',
      out_file: 'logs/pm2-out.log',
      merge_logs: true,
    },
    {
      name: 'chit-realtime',
      cwd: __dirname,
      script: 'dist/realtime-server.js',
      instances: 1,
      exec_mode: 'fork',
      env: {
        NODE_ENV: 'production',
      },
      max_memory_restart: '512M',
      kill_timeout: 10000,
      time: true,
      error_file: 'logs/realtime-error.log',
      out_file: 'logs/realtime-out.log',
      merge_logs: true,
    },
  ],
};
