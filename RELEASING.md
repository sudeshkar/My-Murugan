# Adding characters and releasing updates

Everyone who installed the app gets the newest release when they press **Get new characters and updates**.

## Add a character

1. Add an entry to `src/characters.json`: an `id`, and its name and short description in English and Tamil.
2. Put its picture in `assets/characters/<id>.png` (square, transparent background).
3. Add its loader to `src/characters.js`. The model must offer the same controls as `createMurugan()` in `src/murugan.js`.

It then appears in the dashboard with a "New" mark and a **Choose** button.

## Release

1. Raise `version` in `package.json`, for example from 1.0.0 to 1.1.0. Without a higher number nobody is offered the update.
2. Run `npm run dist`.
3. Create a GitHub release tagged `v1.1.0` and attach these files from `release/`, with their names unchanged:
   - `Murugan-Desktop-Setup-1.1.0.exe`
   - `Murugan-Desktop-Setup-1.1.0.exe.blockmap`
   - `latest.yml` (the update button reads this one)
   - `Murugan-Desktop-Portable-1.1.0.exe`

Install the new version yourself before publishing it. The installer is not signed, so anyone who can publish releases
here can send software to everyone who presses the button. Protect the GitHub account with two-factor authentication.
