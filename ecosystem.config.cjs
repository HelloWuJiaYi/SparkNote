module.exports = {
  apps: [
    {
      name: "sparknote",
      script: "backend/src/server.js",
      cwd: "/var/www/tool/sparknote",
      instances: 1,
      exec_mode: "fork",
      env: {
        NODE_ENV: "production"
      },
      error_file: "/var/www/tool/sparknote/logs/error.log",
      out_file: "/var/www/tool/sparknote/logs/app.log",
      time: true
    }
  ]
};
