#!/usr/bin/env python3
"""Configure a ZED-F9P (simpleRTK2B) as an RTK base from Linux. No u-center needed.

  pip install pyubx2 pyserial
  ./f9p_base.py /dev/ttyACM0 survey            # survey-in: averages until 2 m / 5 min, prints the result
  ./f9p_base.py /dev/ttyACM0 fixed LAT LON HGT # fixed position (deg, deg, ellipsoidal metres) — repeatable forever
  ./f9p_base.py /dev/ttyACM0 watch             # print survey-in progress / fix status

Workflow: run 'survey' once with the antenna in its final roof spot (let it run an hour or more for a
good mean — longer = better), copy the LAT LON HGT it prints, then run 'fixed' with them. The fixed
position is written to FLASH so every power-up broadcasts identical corrections; the local grid never drifts.
Corrections (RTCM3 1005/1074/1084/1094/1124/1230) go out UART2 to the ArduSimple radio, as the kit is pre-wired.
"""
import sys, time
from serial import Serial
from pyubx2 import UBXMessage, UBXReader, SET, UBX_PROTOCOL

LAYERS = 1 | 2 | 4  # RAM + BBR + FLASH
RTCM = ["1005", "1074", "1084", "1094", "1124", "1230"]

def valset(ser, items):
    ser.write(UBXMessage.config_set(LAYERS, 0, items).serialize()); time.sleep(0.2)

def common(ser):
    valset(ser, [(f"CFG_MSGOUT_RTCM_3X_TYPE{t}_UART2", 1) for t in RTCM] + [("CFG_UART2OUTPROT_RTCM3X", 1), ("CFG_UART2_BAUDRATE", 38400),
                 ("CFG_MSGOUT_UBX_NAV_SVIN_USB", 1), ("CFG_MSGOUT_UBX_NAV_PVT_USB", 1)])

def survey(ser):
    common(ser); valset(ser, [("CFG_TMODE_MODE", 1), ("CFG_TMODE_SVIN_ACC_LIMIT", 20000), ("CFG_TMODE_SVIN_MIN_DUR", 300)])  # 2.0 m, 300 s minimum
    print("survey-in started; watching (Ctrl-C to stop)…"); watch(ser)

def fixed(ser, lat, lon, hgt):
    lat_i, lon_i, h_cm = round(lat * 1e7), round(lon * 1e7), round(hgt * 100)
    lat_hp, lon_hp, h_hp = round((lat * 1e7 - lat_i) * 100), round((lon * 1e7 - lon_i) * 100), round((hgt * 100 - h_cm) * 100)
    common(ser)
    valset(ser, [("CFG_TMODE_MODE", 2), ("CFG_TMODE_POS_TYPE", 1), ("CFG_TMODE_LAT", lat_i), ("CFG_TMODE_LAT_HP", lat_hp),
                 ("CFG_TMODE_LON", lon_i), ("CFG_TMODE_LON_HP", lon_hp), ("CFG_TMODE_HEIGHT", h_cm), ("CFG_TMODE_HEIGHT_HP", h_hp),
                 ("CFG_TMODE_FIXED_POS_ACC", 100)])  # 1 cm claimed accuracy
    print(f"fixed base set to {lat:.9f}, {lon:.9f}, {hgt:.3f} m and saved to flash")

def watch(ser):
    for _, msg in UBXReader(ser, protfilter=UBX_PROTOCOL):
        if msg.identity == "NAV-SVIN":
            print(f"survey: {msg.dur}s  mean acc {msg.meanAcc/10000:.2f} m  valid={msg.valid} active={msg.active}", end="  ")
            if msg.valid: print(f"\n→ ./f9p_base.py PORT fixed {msg.meanX/100:.3f}… (ECEF; use NAV-PVT lat/lon/height below instead)")
        elif msg.identity == "NAV-PVT":
            print(f"pos {msg.lat:.9f} {msg.lon:.9f} h={msg.height/1000:.3f} m fix={msg.fixType}")

if __name__ == "__main__":
    port, cmd = sys.argv[1], sys.argv[2]
    with Serial(port, 38400, timeout=3) as ser:
        {"survey": lambda: survey(ser), "fixed": lambda: fixed(ser, *map(float, sys.argv[3:6])), "watch": lambda: watch(ser)}[cmd]()
