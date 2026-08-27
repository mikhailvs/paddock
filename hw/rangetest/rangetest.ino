// ESP-NOW range test. Flash the SAME sketch to two ESP32s; set ROLE below.
// BASE: sits where the RTK base will live (roof). Broadcasts a counter 10x/s.
// ROVER: walk the property. It hosts WiFi "paddock-range" (no password);
//        open http://192.168.4.1 on the phone to see packets/s and RSSI live.
// Arduino-ESP32 core 3.x. No libraries needed.
#define ROLE_BASE 0   // 1 = base, 0 = rover
#include <WiFi.h>
#include <esp_now.h>
#include <WebServer.h>
#ifndef LED_BUILTIN
#define LED_BUILTIN 2   // most ESP32 dev boards; change if yours differs
#endif

static const uint8_t BCAST[6] = {0xff,0xff,0xff,0xff,0xff,0xff};
volatile uint32_t got = 0, lastSeq = 0, lost = 0; volatile int rssi = 0;
uint32_t window[10]; uint8_t wi = 0; // packets per 1 s over last 10 s
WebServer server(80);

void onRecv(const esp_now_recv_info_t *info, const uint8_t *data, int len) {
  uint32_t seq; memcpy(&seq, data, 4);
  if (lastSeq && seq > lastSeq + 1) lost += seq - lastSeq - 1;
  lastSeq = seq; got++; rssi = info->rx_ctrl->rssi;
}
void page() {
  uint32_t sum = 0; for (int i = 0; i < 10; i++) sum += window[i];
  String s = "<meta http-equiv=refresh content=1><meta name=viewport content='width=device-width'><body style='font:32px system-ui;padding:20px'>";
  s += "<b>" + String(window[(wi + 9) % 10]) + "</b> pkt/s (base sends 10)<br>avg 10s: " + String(sum / 10.0, 1);
  s += "<br>RSSI <b>" + String(rssi) + "</b> dBm<br>total " + String(got) + " · lost " + String(lost);
  s += "<p style='font-size:20px'>>8 pkt/s & RSSI > -85: good. <5 pkt/s or < -90: marginal, plan a mast/relay here.";
  server.send(200, "text/html", s);
}
void setup() {
  Serial.begin(115200);
  WiFi.mode(ROLE_BASE ? WIFI_STA : WIFI_AP_STA);
  if (!ROLE_BASE) { WiFi.softAP("paddock-range", nullptr, 1); server.on("/", page); server.begin(); }
  WiFi.setChannel(1);
  esp_now_init();
  esp_now_peer_info_t p = {}; memcpy(p.peer_addr, BCAST, 6); p.channel = 1; esp_now_add_peer(&p);
  if (!ROLE_BASE) esp_now_register_recv_cb(onRecv);
  pinMode(LED_BUILTIN, OUTPUT);
}
void loop() {
  static uint32_t seq = 0, t = 0, lastGot = 0;
  if (ROLE_BASE) { seq++; esp_now_send(BCAST, (uint8_t*)&seq, 4); digitalWrite(LED_BUILTIN, seq & 1); delay(100); return; }
  server.handleClient();
  if (millis() - t >= 1000) { t = millis(); window[wi] = got - lastGot; wi = (wi + 1) % 10; lastGot = got; digitalWrite(LED_BUILTIN, window[(wi + 9) % 10] > 5); }
}
