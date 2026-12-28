// The 3D models behind characters.json. To add a character: list it in characters.json, put its picture in
// assets/characters/<id>.png, add its loader here, then release a new version. It must offer the same
// controls as createMurugan().
const LOADERS = {
  murugan: async () => (await import('./murugan.js')).createMurugan,
};
export async function loadCharacter(id) {
  const load = Object.hasOwn(LOADERS, id || '') ? LOADERS[id] : LOADERS.murugan;
  return (await load())();
}
