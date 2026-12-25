module.exports = {
  packagerConfig: {
    name: 'Gallery',
    executableName: 'gallery',
    icon: process.platform === 'win32' ? './resources/gallery.ico' : './snap/gui/gallery.png',
    asar: {
      unpack: '**/*.{node,so,so.*,dll}',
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
      /^\/\.github/,
      /^\/docs/,
      /^\/packaging/,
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
      name: '@electron-forge/maker-squirrel',
      config: {
        name: 'gallery',
        authors: 'Ruben Dorado',
        description: 'Gallery local desktop image browser',
        exe: 'gallery.exe',
        setupExe: 'GallerySetup.exe',
        setupIcon: './resources/gallery.ico',
        noMsi: true,
      },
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
