# ARCADE N&H

[العربية](README.md) · **English**

![The platform screen](docs/screenshots/home.jpg)

A console-style game launcher for Windows, made to be used with a controller first. It shows every installed game (Steam, Epic, GOG, Xbox, EA, Ubisoft, Battle.net, Amazon, Riot, itch.io, emulators and standalone games) as 3D game boxes on a shelf, launches them and tracks play time. The interface is in Arabic and English.

**Built with:** Tauri 2 (Rust), React, TypeScript and Vite. The shelf uses CSS 3D transforms, data lives in SQLite (rusqlite), and controllers come through the Web Gamepad API, an XInput thread for the Guide button, and direct reading of DualSense / DualShock 4 pads.

## Download

Get the latest `ARCADE-NH_x.y.z_x64-setup.exe` from [Releases](https://github.com/Nooh24/zeroraf/releases/latest). After that, updates arrive inside the app.

## Screenshots

| The shelf | Themes |
|---|---|
| ![The shelf](docs/screenshots/shelf.jpg) | ![Themes](docs/screenshots/themes.jpg) |
| **Quick menu (Guide button)** | **Help** |
| ![Quick menu](docs/screenshots/quick-menu.jpg) | ![Help](docs/screenshots/help.jpg) |

## New in 1.3

- **Redrawn box sides:** a spine with the cover art, the name and the platform, and an opening edge with clasps and a thumb notch.
- **The logo background moves** on the home screen; it can be turned off in Customise.

## New in 1.2

- **The full logo scene in 4K** behind both pages of the home screen.
- **HDR support:** turns on with games and goes back after them, for every game or just one.
- **Continue playing** shows the game's cover, and the app's name takes the theme's colour.

## New in 1.1

- **New name and logo:** ARCADE N&H.
- **Full covers on their own** (back + spine + front) from GameTDB and LaunchBox, matched to the game and its platform, with box scans shown whole.
- **Achievements for emulator games** from your RetroAchievements account, and a notification while playing when you unlock one (emulators and Steam).
- **Kids lock:** L3 + R3 together, or Ctrl + L.
- **Close the app and send feedback** from the page below the folders.
- **A new animation when a game starts**, and a new 4K opening intro.
- **Make your own theme** from the home page, and Start saves your changes on any settings page.
- **PC games** get their PlayStation cover, then Xbox, matched by the exact name.

## New in 0.9

- **No more stuck Now playing screen:** buttons to go back to the game or open the quick menu, and a switch that stops the Windows Game Bar taking the Xbox button.
- **Your own logo and intro for each folder:** a picture, a GIF or a video.
- **Changeable keyboard keys**, with defaults every keyboard has.
- Custom emulators go to their console's folder, bigger button hints and credits, and your profile and a music switch under the platform screen.
- **Pages under pages:** press down. Under the shelf is a page with the game's hours and achievements; under the platform screen, the settings, controllers and themes. The whole screen slides, nothing shrinks, and a strip under the app name shows which level you are on.
- **Hours and achievements from the official launchers:** Steam and GOG Galaxy play time, and Steam achievements with their pictures, read from this PC with no sign-in.
- **Every controller** shows with its own battery, and several PlayStation pads work at once.
- **ARCADE N&H kept apart from the game:** it only reacts and plays sounds while it is in front, and browsing it over a running game mutes the game until you go back.
- **Reorder the platform folders** in Customize → Position.

## Features

- **3D shelf** with real box shapes for each platform; turn a box around with the right stick to see its back and spine.
- **Platform screen** (PC, Xbox, PS1 to PS5, Switch and more) with a start-up animation for each platform and a **Continue** card for your last game.
- **Automatic covers and backgrounds** from Steam, LaunchBox, libretro and SteamGridDB (front, back and background), with loose name matching; all can be changed by hand.
- **Three shelf styles:** 3D arc, big boxes or classic cover flow.
- **Arabic and English**, with three licensed fonts each (Cairo, Tajawal, IBM Plex Sans Arabic; Inter, Poppins, Rajdhani) built in. See [THIRD_PARTY_FONTS.md](THIRD_PARTY_FONTS.md).
- **Customising (C or L3):** shelf height and box size, the platform screen's size and background, and each platform folder's name, colour, picture, background, or hiding it.
- **Background position** per game and for the platform screen.
- **Eight background music styles** and **six sound sets**, all generated in the app.
- **Play status and ratings**, with filters and sorting.
- **Profiles** with their own play time, favourites and ratings, and a picture you can crop.
- **Stats:** hours this week and month, the last 14 days, top games and platforms.
- **"What to play?"**: the shelf spins and picks a game for you.
- **Discord** "Playing" status.
- **Controller rumble** and **PS4 / PS5 pads over cable or Bluetooth** with no extra software.
- **In-app updates**, signed.

## Suggestions

Ideas and feedback: Telegram [@V3VNL](https://t.me/V3VNL)

## Controls

| Action | Xbox | PlayStation | Keyboard |
|---|---|---|---|
| Play / open | A | ✕ | Enter |
| Back | B | ○ | Esc |
| Game settings (settings on the platform screen) | X | □ | E |
| Details (profiles on the platform screen) | Y | △ | I |
| Search (stats on the platform screen) | View | Create | F |
| Menu | Menu | Options | M |
| Jump left / right (by letter) | LB / RB | L1 / R1 | Q / W |
| Fast move, 10 games | LT / RT | L2 / R2 | PageUp / PageDown |
| Turn the box | right stick or R3 | right stick or R3 | R |
| Customise | L3 | L3 | C |
| Quick menu | View + Menu together (or Guide) | Share + Options together (or PS) | H |

## Building

Needs Node.js 20+, Rust (stable, MSVC) and Visual Studio 2022 Build Tools with "Desktop development with C++".

```powershell
npm install
npm run tauri dev      # development
npm run tauri build    # release build and NSIS installer (signed updates: see UPDATES.md)
npm run dev            # interface only, in a browser at http://localhost:1420, with sample data
cd src-tauri; cargo test --lib
```

Your data is kept in `%APPDATA%\GameShelf`.

## Copyright and licence

© 2026 [Nooh24](https://github.com/Nooh24) and KIRA. All rights reserved.

Developers: Nooh24 · KIRA

ARCADE N&H is proprietary, not open source. The code is published to be read. Personal use is free; copying, modifying, republishing, selling it or using its name needs written permission. See [LICENSE](LICENSE).

Game and platform names and their covers belong to their owners. ARCADE N&H is not affiliated with Sony, Microsoft, Nintendo or any other company.
