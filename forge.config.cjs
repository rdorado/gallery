module.exports = {
  packagerConfig: {
    name: 'Gallery',
    executableName: 'gallery',
    icon: './snap/gui/gallery.png',
    asar: {
      unpack: '**/*.{node,so,so.*}',
      unpackDir: '{dist/assets,dist/electron/main/workers,node_modules/sqlite3,node_modules/sharp,node_modules/@img}',
    },
    ignore: [
      /^\/src\/renderer/,
      /^\/electron/,
      /^\/tests/,
      /^\/snap/,
      /^\/scripts/,
      /^\/out/,
      /^\/parts/,
      /^\/stage/,
      /^\/prime/,
      /\.snap$/,
      /^\/\.git/,
      /^\/gallery\.db/,
    ],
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
          name: 'gallery',
          productName: 'Gallery',
          maintainer: 'Ruben Dorado <ruben.dorados@gmail.com>',
          homepage: 'https://rubendorado.com',
          icon: './snap/gui/gallery.png',
        },
      },
    },
  ],
};
