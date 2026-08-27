# paddock hardware

Build either with Arduino IDE (open the .ino) or PlatformIO: `cd hw/rangetest && pio run -t upload` (board: esp32dev; change in platformio.ini).

## rangetest/ — do this first ($0 if you own two ESP32s)
Flash `rangetest.ino` to two boards, one with `ROLE_BASE 1`. Put the base where the RTK base will live (roof peak). Walk the rover to every corner and the far side of the shop; join WiFi **paddock-range**, open http://192.168.4.1. >8 pkt/s and RSSI above −85 dBm = ESP-NOW corrections will reach there. Marginal spots need a mast or a relay.

## bridge/ — one ESP32, sits on the pole with the Postcard
Why: iOS only feeds MFi receivers to Safari, and an https page can't talk to LAN devices. So the bridge serves paddock itself over http and streams NMEA to it over a WebSocket.

1. `./embed.sh` (packs the app into `paddock_files.h`).
2. Install libraries *ESP Async WebServer* and *Async TCP*; set `SSID`/`PASS` to the Postcard's AP; flash.
3. On the Postcard (RTK Everywhere): WiFi → AP mode; TCP/UDP → **UDP Server on**, port 10110.
4. Phone: join the Postcard WiFi, open **http://paddock.local**. The HUD shows `RTK`, `FLOAT` or `GPS` and the receiver's accuracy.

Data lives per origin: the http://paddock.local copy and the GitHub Pages copy have separate storage — move with Export/Import GeoJSON.
