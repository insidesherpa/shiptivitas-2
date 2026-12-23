const fs = require('node:fs');
const babel = require('@babel/core');

fs.mkdirSync('build', { recursive: true });
fs.writeFileSync('build/server.js', babel.transformFileSync('server.js').code);
