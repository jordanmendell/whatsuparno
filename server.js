// Entry point. If Spaces storage is configured, restore the data files from the bucket first,
// then start the app. Without Spaces settings this simply starts the app.
const path = require('path');
const DATA_DIR = process.env.DATA_DIR ? path.resolve(process.env.DATA_DIR) : path.join(__dirname, 'data');
const storage = require('./storage').create(process.env, DATA_DIR);
storage.restore().then(() => require('./app.js')).catch((e) => {
  console.error('Startup stopped: ' + e.message);
  process.exit(1);
});
