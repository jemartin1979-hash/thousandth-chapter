const m = require("metro");
const cfg = require("expo/metro-config").getDefaultConfig(process.cwd());
cfg.maxWorkers = 2;
(async () => {
  for (const platform of ["android", "ios"])
    await m.runBuild(cfg, {
      entry: "native/index.js",
      out: "/tmp/reader-" + platform + ".js",
      platform,
      dev: false,
      minify: true,
    });
})();
