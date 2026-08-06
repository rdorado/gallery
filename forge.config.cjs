module.exports = {
  packagerConfig: {
    asar: {
      unpack: "{public/**}"
    },
  },
  rebuildConfig: {},
  makers: [
    {
      name: '@electron-forge/maker-zip',
      platforms: ['darwin', 'linux', 'win32'],
    },
  ],
};
