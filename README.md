# Nightshift

A three-lap combat race through Shinra Circuit for one to eight drivers. Play
in a desktop browser using a keyboard. Quick Race adds seven AI opponents.
Create Room lets the host choose how many slots to leave open for friends.

## Run locally

1. Install [Node.js 24 LTS](https://nodejs.org/en/download) with npm. Use a
   current version of Chrome, Edge, Firefox or another WebGL 2 browser with
   graphics acceleration enabled.
2. Extract the download. Open a terminal in the extracted `nightshift` folder,
   alongside `package.json`.
3. Install the locked dependencies and start the server.

   ```sh
   npm ci
   npm start
   ```

4. Keep that terminal open. Go to [http://localhost:3000](http://localhost:3000)
   and select **Quick Race**. The first launch loads the local 3D assets and
   compiles shaders. Press **W** when the countdown begins.

The compiled C++ engine is included. A compiler, external CDN, API key and
database are unnecessary for play. The server also hosts the single-player
simulation. Opening the HTML file directly skips that server. Press Ctrl+C
in the terminal to stop it.

## Play over the same Wi-Fi or LAN

1. Start the game on one computer using the steps above. Connect every computer
   to the same local network. Allow incoming TCP port 3000 on the host's
   **private** network if the firewall prompts you.
2. Find the host's local IPv4 address. On Windows, run `ipconfig` and read the
   IPv4 address of the active Ethernet or Wi-Fi adapter. On macOS, check
   System Settings → Network → Wi-Fi → Details → TCP/IP. On Linux, run
   `hostname -I` and choose the address belonging to that LAN.
3. Everyone, including the host, opens the same LAN address in a browser.
   For a host with address `192.168.1.42`, use `http://192.168.1.42:3000`.
   This also makes **Copy invite link** use a reachable hostname. A link
   containing `localhost` points back to the computer opening it.
4. Select **Create Room** on the host. Share the four-letter room code, or
   select **Copy invite link**. Other drivers select **Join Room** and enter
   the code. The invitation URL fills in the code automatically.
5. Enter nicknames and pick colors. The host can turn **Fill grid with AI**
   on or off. Every guest selects **Ready**, then the host selects
   **Start race**. The countdown waits for all clients to load the track.
6. After the results, the host selects **Back to lobby** to keep the room code
   and set up another race. If the host leaves, the next connected player
   becomes the host.

For connectivity issues, open `http://192.168.1.42:3000/health` with the
actual host address. A successful response contains `{"ok":true}`. Check
the firewall and Wi-Fi client isolation if the URL works only on the host.
Guest networks often prevent direct connections.

## Deploy on Render

1. Create a GitHub repository. Put the contents of the extracted
   `nightshift` folder at the root and commit them. Include the lockfile,
   `public/assets`, `public/wasm/racer.wasm`, `engine`, `scripts`, and the
   credits. Exclude `node_modules`. GitHub's **Add file → Upload files** also
   works. Upload the individual files and folders together.
2. Sign in at the [Render dashboard](https://dashboard.render.com/). Choose
   **New → Web Service**, connect GitHub and select the repository. Choose
   a region near the players.
3. Choose **Node** and the **Free** instance if available. Keep the root
   directory empty when `package.json` is at the repository root. Set
   **Build Command** to `npm ci --omit=dev`, **Start Command** to `npm start`,
   and the **NODE_VERSION** environment variable to `24`. Under Advanced,
   set **Health Check Path** to `/health`. Leave the port to Render.
4. Select **Create Web Service**. Wait for **Live** and check the published
   HTTPS address with `/health` appended. Open the base address to play.
5. Select **Create Room** and **Copy invite link**. Friends open the link,
   confirm **Join Room**, set their profiles and click **Ready**. The host
   clicks **Start race**.

The included [render.yaml](render.yaml) defines the same single Node service
for **New → Blueprint**. Use one deployment method. A static host cannot run
the Socket.IO server. The free tier may sleep while idle, so the first player
may wait for startup. Availability and quotas depend on
[Render's free service terms](https://render.com/docs/free).
The room list is in memory. Restarts clear rooms. Keep a single instance so all
friends reach the same simulation. Anyone who knows a room code can join an
open lobby. Refreshing or disconnecting during a race forfeits that run.

## Driving

| Keys | Action |
| --- | --- |
| W / ↑ | Accelerate |
| S / ↓ | Brake, then reverse |
| A and D / ← and → | Steer |
| Space while steering | Drift above 54 km/h. Hold for at least a third of a second and release for a boost |
| Q / E | Cycle through the three inventory slots |
| Shift / Enter | Use the selected power-up |
| X | Shoot a Shunt or Bolt backward. Mines deploy behind you automatically |
| Esc | Open the race menu. Quick Race pauses. Online races keep running |
| M | Mute or unmute audio |

Drive through the floating icons to collect powers. Each driver gets a chance
at the opening row. Later rows are shared and refill after 2.25 seconds. Dodge
attacks by steering or use a Shield when the incoming warning appears.

| Power | Effect |
| --- | --- |
| Shunt | Seeks the closest opponent in the firing direction for 40 damage |
| Nitro | Boosts for 2.6 seconds with a top speed of 378 km/h |
| Bolt | Launches three straight darts for 16 damage each |
| Mine | Arms behind you and inflicts 36 damage |
| Shield | Absorbs attacks for five seconds |
| Barge | Pushes rivals within 17 metres sideways and deals 28 damage |
| Repair | Restores up to 55 health, capped at 100 |

A wreck clears your items. After 1.65 seconds you return with full health
and temporary protection. Cross three checkpoints and the finish line on each
2.31 km lap. The race ends after the field finishes, 50 seconds after the
first finisher, or at seven minutes. Once all human drivers finish, the
remaining AI simulation speeds up so everyone can see the standings sooner.

## Graphics and sound

Open the gear in the menu, or press **Esc → Settings** during a race.
Settings are saved in the browser. The FPS counter also shows the active preset.

| Preset | Rendering |
| --- | --- |
| High | Native pixel ratio, planar wet-road reflections, dynamic shadows, UnrealBloom, FXAA, speed blur, tire spray and full particle density |
| Medium | Up to 1.25× pixel ratio, reduced-resolution bloom, FXAA, lighter reflections and medium particles |
| Low | Up to 1× pixel ratio with a 0.75× floor on large standard displays, additive light sprites, reduced geometry and no post-processing |
| Auto | Picks a starting preset from the GPU, display size and available processor cores |

**Reduce quality below 30 FPS** lowers the preset after five slow one-second
samples in a row. Turn it off to keep a fixed preset. Frame rate depends on
the GPU, resolution, drivers and browser. A software WebGL implementation is
slow. On integrated graphics, start with Low and a smaller browser window.
The **Volume** slider and **Mute audio** option control all Web Audio effects.
Click or press a key to enable the browser audio context.

## Implementation and testing

- [engine/racer.cpp](engine/racer.cpp) is the freestanding C++17 engine.
  It builds the closed spline, drives the handling and drift model, computes
  contact and AI steering, tracks checkpoints, handles projectile motion and
  damage, and calculates chase camera, body pose and particle motion.
- [public/js/engine.js](public/js/engine.js) loads that same WebAssembly binary
  in the browser and Node. Fixed typed arrays share memory with C++.
- [server.js](server.js) hosts the Express app and Socket.IO rooms.
  [race.js](race.js) advances the authoritative simulation at 60 Hz and sends
  snapshots at 20 Hz. Clients send controls, predict local movement and blend
  corrections. Remote cars interpolate in track coordinates. Pickup timers,
  hits and results are server-controlled.
- [public/js](public/js) contains the Three.js WebGL 2 renderer, road shaders,
  scenery, cars, effects, physics bindings, network client, HUD, UI, powers
  and Web Audio synthesizer. The renderer batches repeated scenery and reuses
  the projectile and particle pools.
- Run `npm ci` then `npm test` for the simulation and multiplayer transport
  tests. These use ephemeral local ports. Run `npm run dev` for server watch
  mode.

### Optional engine rebuild

The project ships with `public/wasm/racer.wasm`. To modify the C++ source,
install [Zig 0.13.0](https://ziglang.org/download/) and use a POSIX shell
such as Linux, macOS or WSL. With `zig` on your PATH, run the following.

```sh
npm run build:engine
npm test
```

To select a specific compiler, run `ZIG=/path/to/zig npm run build:engine`.
Commit the new WASM file along with the source change. Restart the game
server and reload clients so both use the same build.

### Optional mesh rebuild

The prepared vehicle is included. To reproduce it, download the source
[Car Concept GLB](https://raw.githubusercontent.com/KhronosGroup/glTF-Sample-Assets/main/Models/CarConcept/glTF-Binary/CarConcept.glb)
to the project root. In a Python virtual environment, run the following.

```sh
python -m pip install numpy scipy meshoptimizer==0.2.30a0
python scripts/pack-car.py CarConcept.glb
```

See [CREDITS.md](CREDITS.md) for the vehicle license, modifications, lighting
probe, asphalt maps, fonts and software notices. Credits are also accessible
through the Settings panel.
