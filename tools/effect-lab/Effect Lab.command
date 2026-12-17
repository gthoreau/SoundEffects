#!/bin/sh
# Double-click: opens the Effect Lab with "Add to SoundEffects" working.
cd "$(dirname "$0")" && exec /usr/bin/python3 lab-server.py
