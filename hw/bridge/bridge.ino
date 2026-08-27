// paddock bridge: lets an iPhone web app read an RTK receiver. Serves paddock over
// plain http and pushes $GGA lines over a WebSocket at /nmea. Two input modes:
//
//  SOURCE_UART (ArduSimple simpleRTK2B etc.): the ESP32 hosts WiFi "paddock" itself and reads
//     NMEA from the receiver's UART. Wire receiver TX → GPIO16 (RX2), GND–GND, 5 V from the same bank.
//     Phone: join WiFi "paddock", open http://192.168.4.1 (or http://paddock.local).
//  SOURCE_UDP  (SparkFun Postcard / RTK Everywhere): joins the receiver's AP and listens to its
//     UDP NMEA broadcast (TCP/UDP menu → UDP Server ON, port 10110). Phone joins the same AP.
//
// Libraries (Library Manager): "ESP Async WebServer" + "Async TCP" (mathieucarbou forks). Core 3.x.
// Run ./embed.sh first to generate paddock_files.h from the app.
#include <WiFi.h>
#include <WiFiUdp.h>
#include <ESPmDNS.h>
#include <ESPAsyncWebServer.h>
#include "paddock_files.h"

#define SOURCE_UART 1              // 1 = UART (ArduSimple), 0 = UDP (Postcard)
const char* SSID = "RTK Config";   // UDP mode: receiver's AP name. UART mode: name of the AP we host
const char* PASS = "";
const uint16_t NMEA_PORT = 10110;
const uint32_t UART_BAUD = 38400;  // simpleRTK2B default UART1 baud (115200 on some configs)

AsyncWebServer server(80); AsyncWebSocket ws("/nmea"); WiFiUDP udp; char buf[512];

void serveGz(const char* path, const char* type, const uint8_t* data, size_t len) {
  server.on(path, HTTP_GET, [=](AsyncWebServerRequest* r) {
    AsyncWebServerResponse* res = r->beginResponse(200, type, data, len); res->addHeader("Content-Encoding", "gzip"); r->send(res);
  });
}
void setup() {
  Serial.begin(115200);
#if SOURCE_UART
  Serial2.begin(UART_BAUD, SERIAL_8N1, 16, 17); WiFi.mode(WIFI_AP); WiFi.softAP("paddock");
  Serial.printf("bridge hosting WiFi 'paddock' at http://%s\n", WiFi.softAPIP().toString().c_str());
#else
  WiFi.mode(WIFI_STA); WiFi.begin(SSID, PASS);
  while (WiFi.status() != WL_CONNECTED) { delay(250); Serial.print('.'); }
  Serial.printf("\nbridge at http://%s  (http://paddock.local)\n", WiFi.localIP().toString().c_str());
  udp.begin(NMEA_PORT);
#endif
  MDNS.begin("paddock");
  serveGz("/", "text/html", index_html_gz, index_html_gz_len);
  serveGz("/index.html", "text/html", index_html_gz, index_html_gz_len);
  serveGz("/app.js", "application/javascript", app_js_gz, app_js_gz_len);
  serveGz("/geo.js", "application/javascript", geo_js_gz, geo_js_gz_len);
  serveGz("/manifest.json", "application/json", manifest_json_gz, manifest_json_gz_len);
  serveGz("/icon.svg", "image/svg+xml", icon_svg_gz, icon_svg_gz_len);
  server.addHandler(&ws); server.begin();
}
void push(char* text) { for (char* line = strtok(text, "\r\n"); line; line = strtok(nullptr, "\r\n")) if (strstr(line, "GGA,")) ws.textAll(line); }
void loop() {
#if SOURCE_UART
  static size_t i = 0;
  while (Serial2.available()) { char c = Serial2.read(); if (c == '\n' || i >= sizeof buf - 1) { buf[i] = 0; push(buf); i = 0; } else buf[i++] = c; }
#else
  int n = udp.parsePacket();
  if (n > 0) { n = udp.read(buf, sizeof buf - 1); buf[n] = 0; push(buf); }
  if (WiFi.status() != WL_CONNECTED) { WiFi.reconnect(); delay(1000); }
#endif
  ws.cleanupClients();
}
