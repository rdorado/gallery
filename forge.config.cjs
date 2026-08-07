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
    {
      name: '@electron-forge/maker-deb',
      config: {
        options: {
          maintainer: 'Ruben Dorado <ruben.dorados@gmail.com>',
          homepage: 'https://rubendorado.com',
          icon: './icon.png'
        }
      },
    },
  ],
};
