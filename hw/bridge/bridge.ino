// paddock bridge: lets an iPhone web app read an RTK Postcard (or any receiver
// broadcasting NMEA over UDP). Joins the receiver's WiFi AP, serves paddock over
// plain http, and pushes $GGA lines over a WebSocket at /nmea.
//
// RTK Everywhere setup on the Postcard: WiFi → AP mode; TCP/UDP menu → UDP Server ON (port 10110).
// Phone: join the Postcard's WiFi, open http://paddock.local (or the IP printed on Serial).
//
// Libraries (Library Manager): "ESP Async WebServer" + "Async TCP" (mathieucarbou forks). Core 3.x.
// Run ./embed.sh first to generate paddock_files.h from the app.
#include <WiFi.h>
#include <WiFiUdp.h>
#include <ESPmDNS.h>
#include <ESPAsyncWebServer.h>
#include "paddock_files.h"

const char* SSID = "RTK Config";   // RTK Everywhere default AP name; change if you renamed it
const char* PASS = "";             // default has no password
const uint16_t NMEA_PORT = 10110;

AsyncWebServer server(80); AsyncWebSocket ws("/nmea"); WiFiUDP udp; char buf[512];

void serveGz(const char* path, const char* type, const uint8_t* data, size_t len) {
  server.on(path, HTTP_GET, [=](AsyncWebServerRequest* r) {
    AsyncWebServerResponse* res = r->beginResponse(200, type, data, len); res->addHeader("Content-Encoding", "gzip"); r->send(res);
  });
}
void setup() {
  Serial.begin(115200); WiFi.mode(WIFI_STA); WiFi.begin(SSID, PASS);
  while (WiFi.status() != WL_CONNECTED) { delay(250); Serial.print('.'); }
  Serial.printf("\nbridge at http://%s  (http://paddock.local)\n", WiFi.localIP().toString().c_str());
  MDNS.begin("paddock"); udp.begin(NMEA_PORT);
  serveGz("/", "text/html", index_html_gz, index_html_gz_len);
  serveGz("/index.html", "text/html", index_html_gz, index_html_gz_len);
  serveGz("/app.js", "application/javascript", app_js_gz, app_js_gz_len);
  serveGz("/geo.js", "application/javascript", geo_js_gz, geo_js_gz_len);
  serveGz("/manifest.json", "application/json", manifest_json_gz, manifest_json_gz_len);
  serveGz("/icon.svg", "image/svg+xml", icon_svg_gz, icon_svg_gz_len);
  server.addHandler(&ws); server.begin();
}
void loop() {
  int n = udp.parsePacket();
  if (n > 0) { n = udp.read(buf, sizeof buf - 1); buf[n] = 0;
    for (char* line = strtok(buf, "\r\n"); line; line = strtok(nullptr, "\r\n"))
      if (strstr(line, "GGA,")) ws.textAll(line); }
  ws.cleanupClients();
  if (WiFi.status() != WL_CONNECTED) { WiFi.reconnect(); delay(1000); }
}
