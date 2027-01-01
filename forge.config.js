export default {
  packagerConfig: {
    asar: true,
    ignore: /^\/(?!desktop(?:\/|$)|public(?:\/|$)|package\.json$|(?:lookups|booster-sets|scryfall-client|spellbook-client|recommander-client)\.mjs$)/
  },
  makers: [
    { name:'@electron-forge/maker-squirrel', config:{name:'Arcana', setupExe:'ArcanaSetup.exe'} },
    { name:'@electron-forge/maker-dmg', config:{format:'ULFO'} }
  ]
};
