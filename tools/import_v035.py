"""Scales the 256 px per tile art down for the game and stores it as WebP with alpha.

Usage: python tools/import_v035.py ART_ROOT SOUND_ROOT
ART_ROOT holds first-shift-v035-art and first-shift-v031-art. Needs Pillow.
"""
import os
import shutil
import sys

from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SPRITES = os.path.join(ROOT, 'assets', 'sprites')
SOUNDS = os.path.join(ROOT, 'assets', 'sounds')
SCALE = 160 / 256  # two and a half times the size on screen at default zoom
ENTRY = ['truck_body', 'truck_door', 'truck_track', 'truck_lamp', 'west_gate', 'west_gate_shutter', 'hq_door', 'hq_doorway', 'escort_lamp', 'escort_lamp_glow']
EYES = [k + s for k in ('runner', 'spitter', 'brute', 'boss') for s in ('_eyes_off', '_eyes_red')]


def store(src, name, scale):
    im = Image.open(src).convert('RGBA')
    if scale != 1:
        # Premultiplied, so that no colour from transparent pixels bleeds into the edge.
        im = im.convert('RGBa').resize((round(im.width * scale), round(im.height * scale)), Image.LANCZOS).convert('RGBA')
    im.save(os.path.join(SPRITES, name + '.webp'), quality=90, alpha_quality=95, method=6)
    old = os.path.join(SPRITES, name + '.png')
    if os.path.exists(old):
        os.remove(old)


art, foley = sys.argv[1:3]
entry = os.path.join(art, 'first-shift-v035-art', 'entry', 'png')
for n in ENTRY:
    store(os.path.join(entry, n + '.png'), n, SCALE)
for n in EYES:
    store(os.path.join(entry, n + '.png'), n, 1)
for n in ('hq', 'hq_glow'):
    store(os.path.join(art, 'first-shift-v031-art', 'png', n + '.png'), n, SCALE)
depot, station, garden, well = (os.path.join(art, *p, 'png') for p in (('first-shift-v031-art',), ('first-shift-v035-art', 'station'), ('first-shift-v035-art', 'garden'), ('first-shift-v035-art', 'well')))
# Machines, street furniture and goods.
for folder, names in [(depot, ['miner', 'miner_fan', 'smelter', 'smelter_glow', 'assembler', 'crate', 'safe', 'lamp', 'tram', 'belt_straight', 'belt_rollers', 'belt_curve', ('splitter', 'router'), ('steel', 'item_iron'), ('copper', 'item_copper'), ('ore', 'item_coal')]),
                      (station, ['generator', 'generator_glow', 'salvager', 'salvager_glow', 'drone', 'drone_glow', 'gun', 'gun_barrel', 'gun_glow', 'arc', 'arc_glow', 'repair', 'repair_glow', 'relay', 'relay_glow', 'unloader', 'unloader_glow', 'sorter', 'junction', 'wall', 'fastbelt'])]:
    for n in names:
        n, to = n if isinstance(n, tuple) else (n, n)
        store(os.path.join(folder, n + '.png'), to, SCALE)
# Ground textures (t_) at 64 px per tile, everything painted into the ground (d_) at 80 px per tile.
for folder, names in [(depot, [('ground_concrete', 'concrete'), ('ground_concrete_dirty', 'dirty'), ('ground_snow', 'snow'), ('wall_top', 'rubble')]), (station, [('station_concrete', 'station'), ('station_snow', 'frost'), ('wall_face', 'face')]), (garden, [('garden_floor', 'garden')]), (well, [('well_floor', 'well')])]:
    for n, to in names:
        store(os.path.join(folder, n + '.png'), 't_' + to, 64 / (128 if folder == depot else 256))  # the depot textures were painted at 128 px per tile
for folder, names in [(depot, ['rubble_1', 'rubble_2', 'rubble_3', 'snowdrift_1', 'snowdrift_2', 'snowdrift_3', 'decal_cracks', 'decal_ice', 'grate', 'rail', 'shed3', 'tunnel', 'dispatch', 'switchgear', 'board']), (garden, ['bed_frozen', 'bed_thaw', 'chem_pipe', 'chem_tanks', 'chem_pump', 'broken_glasshouse', 'lab_bench']), (well, ['heat_pipe', 'vent', 'well_quadrant', 'boilers', 'exchanger', 'pipe_scrap', 'well_panel'])]:
    for n in names:
        store(os.path.join(folder, n + '.png'), 'd_' + n, 80 / 256)
store(os.path.join(well, 'well_quadrant_glow.png'), 'well_glow', 48 / 256)
if os.path.exists(os.path.join(SPRITES, 'smelter_off.png')):
    os.remove(os.path.join(SPRITES, 'smelter_off.png'))
for src, name in [('truckDrive_1',) * 2, ('truckBrake_1',) * 2, ('truckOff_1',) * 2, ('truckDoor_1',) * 2, ('stationDoor_1',) * 2, ('armorHit_1', 'hurt_1'), ('armorHit_2', 'hurt_2'), ('armorHit_3', 'hurt_3')]:
    shutil.copyfile(os.path.join(foley, 'assets', 'sounds', src + '.ogg'), os.path.join(SOUNDS, name + '.ogg'))
shutil.copyfile(os.path.join(foley, 'assets', 'sounds', 'bossWind_1.ogg'), os.path.join(SOUNDS, 'bossWind_1.ogg'))
