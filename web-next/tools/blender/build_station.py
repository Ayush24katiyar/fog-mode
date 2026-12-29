"""Build the Change Station night-railway diorama as a single GLB.

Run from the repository root (Blender 5.3):

  & 'C:\\Program Files\\Blender Foundation\\Blender 5.3\\blender.exe' -b --factory-startup `
      --python web-next/tools/blender/build_station.py -- web-next/public/models/change-station.glb

(The backtick is a PowerShell line continuation; on a single line just omit it.)

Conventions
-----------
* Authored in three.js world space: x along the tracks, y up, z across tracks.
* Emitted to Blender as (x, -z, y); Blender's glTF exporter maps Blender
  (x, y, z) -> glTF/three.js (x, z, -y), so the GLB lands at the same world
  coordinates used by ConnectionStage3D.tsx.
* Everything is deterministic (seeded RNG, fixed object/material ordering).
* No image textures: colours + emissive factors only. Normals are intentionally
  omitted so the GLB stays small; GLTFLoader renders the mesh flat-shaded.
* Dynamic sign / clock planes have dedicated materials so three.js can swap in
  CanvasTextures: dyn_sign_train_a, dyn_sign_train_b, dyn_sign_station,
  dyn_sign_platform, dyn_clock.
"""

import math
import os
import random
import sys

import bpy

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from meshkit import MeshBuilder, hex_rgb, vcross, vnorm  # noqa: E402

# ------------------------------------------------------------------ constants

TRACK_A_Z = -4.8
TRACK_B_Z = 4.8
TRACK_S2_Z = 9.2
TRACK_S1_Z = -13.8  # siding behind the far platform (shifted from -9.2: the far platform occupies -10.9..-7.6)
TRACKS = [TRACK_S1_Z, TRACK_A_Z, TRACK_B_Z, TRACK_S2_Z]

ISLAND_X0, ISLAND_X1 = -12.0, 11.0
ISLAND_Z0, ISLAND_Z1 = -1.9, 1.9
ISLAND_Y = 1.0

FAR_X0, FAR_X1 = -18.0, 13.4
FAR_Z0, FAR_Z1 = -10.9, -7.6
FAR_Y = 0.9

Z_FRONT = 15.4  # station building, platform-facing (-z) wall
Z_BACK = 17.8   # station building, south/forecourt (+z) wall
BLD_X0, BLD_X1 = -9.0, 9.0
TOWER_Z0, TOWER_Z1 = 15.0, 17.8
TOWER_TOP = 14.2
CLOCK_Y = 10.1
CLOCK_R = 0.86
SIGN_STATION_W, SIGN_STATION_H = 3.2, 0.66
SIGN_PLATFORM_W, SIGN_PLATFORM_H = 1.8, 0.5
SIGN_TRAIN_W, SIGN_TRAIN_H = 1.8, 0.3375

SIGNAL_X = 7.0
SIGNAL_Z = 2.65

# The footbridge ends at z=9.4 and reaches the station through an L-shaped
# link corridor so every tall near-field element stays inside the orbit's
# min-zoom ball (radius 18.5 around the target).
FOB_X0, FOB_X1 = 13.3, 15.7
FOB_Z0, FOB_Z1 = -10.7, 9.4
FOB_DECK = 5.2
FOB_EAVE = 7.15
FOB_RIDGE = 8.02
COR_Z0, COR_Z1 = 9.4, 10.8       # east-west link corridor (z span)
COR_X0, COR_X1 = 8.9, 10.6       # north-south link corridor (x span)
COR_END_Z = 17.1

# ------------------------------------------------------------------ materials

# name -> {color, rough, metal, emissive=(hex, strength)}
MAT_SPECS = {
    # environment
    "mat_ground": {"color": "#141d2b", "rough": 0.96},
    "mat_ballast": {"color": "#1b2432", "rough": 0.95},
    "mat_sleeper": {"color": "#243040", "rough": 0.9},
    "mat_rail": {"color": "#93a6ba", "rough": 0.28, "metal": 0.88,
                 "emissive": ("#3a2410", 0.25)},
    "mat_platform": {"color": "#2b3a4e", "rough": 0.86},
    "mat_platform_edge": {"color": "#c18d3e", "rough": 0.65,
                          "emissive": ("#c18d3e", 0.28)},
    "mat_steel": {"color": "#1a2536", "rough": 0.62, "metal": 0.35},
    "mat_steel_light": {"color": "#3d516a", "rough": 0.55, "metal": 0.3},
    "mat_roof": {"color": "#0d1624", "rough": 0.72, "metal": 0.15},
    "mat_masonry": {"color": "#3a3f4c", "rough": 0.9},
    "mat_masonry_dark": {"color": "#252c3a", "rough": 0.9},
    "mat_window_warm": {"color": "#ffcf8a", "rough": 0.6,
                        "emissive": ("#ffb45e", 1.55)},
    "mat_window_dim": {"color": "#b48a58", "rough": 0.7,
                       "emissive": ("#a9793f", 0.5)},
    "mat_window_dark": {"color": "#070d17", "rough": 0.25},
    "mat_lamp_warm": {"color": "#ffe2b6", "rough": 0.5,
                      "emissive": ("#ffc47a", 2.4)},
    "mat_awning": {"color": "#9b5c2e", "rough": 0.85},
    "mat_awning_light": {"color": "#c9995c", "rough": 0.85},
    "mat_wood": {"color": "#4a3829", "rough": 0.85},
    "mat_tree": {"color": "#14261f", "rough": 0.92},
    "mat_tree_light": {"color": "#1d3329", "rough": 0.92},
    "mat_skyline": {"color": "#0c1625", "rough": 0.95},
    "mat_skyline_lit": {"color": "#e7b46c", "rough": 0.6,
                        "emissive": ("#e7a253", 1.35)},
    "mat_signal_green": {"color": "#6ee6b0", "rough": 0.5,
                         "emissive": ("#45e0a4", 1.7)},
    "mat_rake_body": {"color": "#1d2e47", "rough": 0.6, "metal": 0.1},
    # trains
    "mat_train_a_body": {"color": "#2c476b", "rough": 0.52, "metal": 0.12},
    "mat_train_b_body": {"color": "#263a5e", "rough": 0.52, "metal": 0.12},
    "mat_train_stripe": {"color": "#9a7640", "rough": 0.5, "metal": 0.25},
    "mat_train_under": {"color": "#05090f", "rough": 0.72},
    "mat_train_glow_a": {"color": "#ffd49a", "rough": 0.55,
                         "emissive": ("#ffbe72", 1.7)},
    "mat_train_glow_b": {"color": "#f4cc8a", "rough": 0.55,
                         "emissive": ("#edb264", 1.55)},
    "mat_train_headlamp": {"color": "#fff2d4", "rough": 0.4,
                           "emissive": ("#ffe0a8", 3.0)},
    "mat_tail_lamp": {"color": "#ff5a70", "rough": 0.45,
                      "emissive": ("#ff3048", 2.6)},
    # dynamic (replaced by CanvasTexture in three.js)
    "dyn_sign_train_a": {"color": "#08111f", "rough": 0.5},
    "dyn_sign_train_b": {"color": "#08111f", "rough": 0.5},
    "dyn_sign_station": {"color": "#08111f", "rough": 0.5},
    "dyn_sign_platform": {"color": "#08111f", "rough": 0.5},
    "dyn_clock": {"color": "#0b1420", "rough": 0.5},
}

# short material labels
GROUND = "mat_ground"
BALLAST = "mat_ballast"
SLEEPER = "mat_sleeper"
RAIL = "mat_rail"
PLATFORM = "mat_platform"
EDGE = "mat_platform_edge"
STEEL = "mat_steel"
SL = "mat_steel_light"
ROOF = "mat_roof"
MASONRY = "mat_masonry"
MDARK = "mat_masonry_dark"
WIN_WARM = "mat_window_warm"
WIN_DIM = "mat_window_dim"
WIN_DARK = "mat_window_dark"
LAMP = "mat_lamp_warm"
AWNING = "mat_awning"
AWNING_LT = "mat_awning_light"
WOOD = "mat_wood"
TREE = "mat_tree"
TREE_LT = "mat_tree_light"
SKYLINE = "mat_skyline"
SKY_WIN = "mat_window_warm"  # skyline specks share the warm window material (one less draw call)
SIG_GREEN = "mat_signal_green"
RAKE_BODY = "mat_rake_body"
TA_BODY = "mat_train_a_body"
TB_BODY = "mat_train_b_body"
T_STRIPE = "mat_train_stripe"
T_UNDER = "mat_train_under"
TA_GLOW = "mat_train_glow_a"
TB_GLOW = "mat_train_glow_b"
T_HEAD = "mat_train_headlamp"
T_TAIL = "mat_tail_lamp"
DYN_TA = "dyn_sign_train_a"
DYN_TB = "dyn_sign_train_b"
DYN_STATION = "dyn_sign_station"
DYN_PLATFORM = "dyn_sign_platform"
DYN_CLOCK = "dyn_clock"

# ------------------------------------------------------------------ helpers


def uv_plane(b, mat, center, normal, half_w, half_h):
    """Vertical double-of-text plane facing `normal`, UV 0..1, text upright."""
    n = vnorm(normal)
    right = vnorm(vcross((0.0, 1.0, 0.0), n))
    cx, cy, cz = center
    corners = [
        (cx - right[0] * half_w, cy - half_h, cz - right[2] * half_w),
        (cx + right[0] * half_w, cy - half_h, cz + right[2] * half_w),
        (cx + right[0] * half_w, cy + half_h, cz + right[2] * half_w),
        (cx - right[0] * half_w, cy + half_h, cz - right[2] * half_w),
    ]
    uvs = [(0.0, 0.0), (1.0, 0.0), (1.0, 1.0), (0.0, 1.0)]
    b.quad_uv(mat, corners, uvs)


def face_pt(face, u, y, out):
    if face == "-z":
        return (u, y, Z_FRONT - out)
    if face == "+z":
        return (u, y, Z_BACK + out)
    if face == "-x":
        return (BLD_X0 - out, y, u)
    return (BLD_X1 + out, y, u)


def face_box(b, mat, face, u0, u1, y0, y1, o0, o1):
    if face == "-z":
        b.box(mat, u0, u1, y0, y1, Z_FRONT - o1, Z_FRONT - o0)
    elif face == "+z":
        b.box(mat, u0, u1, y0, y1, Z_BACK + o0, Z_BACK + o1)
    elif face == "-x":
        b.box(mat, BLD_X0 - o1, BLD_X0 - o0, y0, y1, u0, u1)
    else:
        b.box(mat, BLD_X1 + o0, BLD_X1 + o1, y0, y1, u0, u1)


def face_poly(b, mat, face, uy_pts, out):
    pts = [face_pt(face, u, y, out) for (u, y) in uy_pts]
    hint = {"-z": (0, 0, -1), "+z": (0, 0, 1), "-x": (-1, 0, 0), "+x": (1, 0, 0)}[face]
    b.poly(mat, pts, hint)


def arch_window(b, face, u, y0, w, h, glass, frame=MDARK, surround=True):
    r = w * 0.5
    rect_h = h - r
    yc = y0 + rect_h
    # glass: rectangular lower sash + semicircular head
    face_box(b, glass, face, u - r, u + r, y0, yc + 0.01, 0.015, 0.05)
    arc = [(u + r * math.cos(math.pi * i / 6.0), yc + r * math.sin(math.pi * i / 6.0))
           for i in range(7)]
    face_poly(b, glass, face, arc, 0.045)
    if surround:
        # jambs
        face_box(b, frame, face, u - r - 0.14, u - r - 0.01, y0 - 0.04, yc + 0.02, 0.0, 0.11)
        face_box(b, frame, face, u + r + 0.01, u + r + 0.14, y0 - 0.04, yc + 0.02, 0.0, 0.11)
        # arch ring
        rr = r + 0.08
        for i in range(6):
            a0 = math.pi * i / 6.0
            a1 = math.pi * (i + 1) / 6.0
            p0 = face_pt(face, u + rr * math.cos(a0), yc + rr * math.sin(a0), 0.055)
            p1 = face_pt(face, u + rr * math.cos(a1), yc + rr * math.sin(a1), 0.055)
            b.beam(frame, p0, p1, 0.13, 0.12)
        # sill
        face_box(b, SL, face, u - r - 0.18, u + r + 0.18, y0 - 0.14, y0 - 0.03, 0.0, 0.17)
    # mullions
    face_box(b, SL, face, u - 0.028, u + 0.028, y0, yc + r - 0.02, 0.05, 0.085)
    if rect_h > 0.6:
        face_box(b, SL, face, u - r, u + r, y0 + rect_h * 0.56, y0 + rect_h * 0.56 + 0.05, 0.05, 0.08)


def pick_glass(rng, warm=0.68, dim=0.17):
    r = rng.random()
    if r < warm:
        return WIN_WARM
    if r < warm + dim:
        return WIN_DIM
    return WIN_DARK


# ------------------------------------------------------------------ ground + tracks


def build_ground_and_tracks(b):
    # ground plane with planar UV 0..1 so three.js can apply a procedural yard texture
    s = 90.0
    b.quad_uv(
        GROUND,
        [(-s, 0.0, s), (s, 0.0, s), (s, 0.0, -s), (-s, 0.0, -s)],
        [(0.0, 0.0), (1.0, 0.0), (1.0, 1.0), (0.0, 1.0)],
        hint=(0.0, 1.0, 0.0),
    )
    for tz in TRACKS:
        # ballast bed + shoulders
        b.box(BALLAST, -50.0, 50.0, 0.0, 0.075, tz - 1.7, tz + 1.7, skip=("-y",))
        b.box(BALLAST, -50.0, 50.0, 0.0, 0.045, tz - 2.25, tz + 2.25, skip=("-y",))
        # sleepers
        x = -49.2
        while x <= 49.2:
            b.box(SLEEPER, x - 0.115, x + 0.115, 0.05, 0.155, tz - 1.28, tz + 1.28, skip=("-y",))
            x += 0.8
        # rails (top at y = 0.24 = train group y)
        for dz in (-0.72, 0.72):
            b.box(RAIL, -49.5, 49.5, 0.145, 0.24, tz + dz - 0.045, tz + dz + 0.045)
    # crossover between track A and track B around x = -18..-10
    b.beam(RAIL, (-18.5, 0.19, TRACK_A_Z - 0.72), (-10.5, 0.19, TRACK_B_Z - 0.72), 0.085, 0.085)
    b.beam(RAIL, (-18.5, 0.19, TRACK_A_Z + 0.72), (-10.5, 0.19, TRACK_B_Z + 0.72), 0.085, 0.085)
    # a couple of point timbers under the crossover
    for i in range(6):
        t = (i + 0.5) / 6.0
        cx = -18.5 + t * 8.0
        cz = TRACK_A_Z + t * (TRACK_B_Z - TRACK_A_Z)
        b.box(SLEEPER, cx - 0.12, cx + 0.12, 0.05, 0.15, cz - 1.5, cz + 1.5)

    # low boundary walls / embankment shadows behind the station and around the yard
    b.box(MDARK, -24.0, 24.0, 0.0, 1.1, 41.0, 41.5, skip=("-y",))
    # platform-approach paved strip between the island platform and the station building
    b.box(PLATFORM, -18.0, 9.0, 0.0, 0.05, 11.3, 14.7, skip=("-y",))


# ------------------------------------------------------------------ island platform


def bench(b, x, z, length=1.5, base_y=ISLAND_Y, facing=1.0):
    """Station bench; backrest at z - facing*0.28, facing +z when facing=+1."""
    half = length * 0.5
    for sx in (-half + 0.14, half - 0.14):
        b.box(STEEL, x + sx - 0.04, x + sx + 0.04, base_y, base_y + 0.42, z - 0.26, z + 0.22)
        b.box(STEEL, x + sx - 0.035, x + sx + 0.035, base_y + 0.36, base_y + 0.95, z - facing * 0.3 - 0.03, z - facing * 0.3 + 0.03)
    for i, dz in enumerate((-0.17, -0.02, 0.13)):
        b.box(WOOD, x - half, x + half, base_y + 0.40, base_y + 0.46, z + dz - 0.055, z + dz + 0.055)
    b.box(WOOD, x - half, x + half, base_y + 0.62, base_y + 0.74, z - facing * 0.31 - 0.03, z - facing * 0.31 + 0.03)
    b.box(WOOD, x - half, x + half, base_y + 0.82, base_y + 0.94, z - facing * 0.31 - 0.03, z - facing * 0.31 + 0.03)


def lamp_post(b, x, z, base_y, height, arm_dz=0.36, bulb_y=None):
    top = base_y + height
    # base, post, collar, arm, lamp head
    b.box(SL, x - 0.17, x + 0.17, base_y, base_y + 0.16, z - 0.17, z + 0.17)
    b.box(STEEL, x - 0.055, x + 0.055, base_y + 0.16, top, z - 0.055, z + 0.055)
    b.box(STEEL, x - 0.09, x + 0.09, top - 0.12, top, z - 0.09, z + 0.09)
    if abs(arm_dz) > 0.01:
        b.beam(STEEL, (x, top - 0.02, z), (x, top - 0.04, z + arm_dz), 0.06, 0.06)
    hy = bulb_y if bulb_y is not None else top - 0.14
    # lantern housing + emissive lens
    lz = z + arm_dz
    b.box(STEEL, x - 0.2, x + 0.2, hy + 0.03, hy + 0.15, lz - 0.2, lz + 0.2)
    b.box(LAMP, x - 0.14, x + 0.14, hy - 0.11, hy + 0.03, lz - 0.14, lz + 0.14)
    return (x, hy - 0.02, lz)


def build_island_platform(b, rng):
    x0, x1, z0, z1 = ISLAND_X0, ISLAND_X1, ISLAND_Z0, ISLAND_Z1
    # mass + overhanging deck
    b.box(PLATFORM, x0, x1, 0.0, 0.95, z0, z1, skip=("-y",))
    b.box(PLATFORM, x0 - 0.12, x1 + 0.12, 0.95, ISLAND_Y, z0, z1)
    # coping bands on both edges
    for zf in (z0 - 0.3, z1):
        b.box(SL, x0 - 0.14, x1 + 0.14, 0.93, 1.004, zf, zf + 0.3)
    # tactile amber strips
    for zc in (z0 + 0.34, z1 - 0.34):
        b.box(EDGE, x0 + 0.15, x1 - 0.15, 0.998, 1.022, zc - 0.11, zc + 0.11)
    # subtle deck seams / centre drain band
    b.box(SL, x0 + 0.4, x1 - 0.4, 1.0, 1.012, -0.055, 0.055)
    # end steps / buffer kerbs at both ends
    for ex, sgn in ((x0, -1.0), (x1, 1.0)):
        b.box(PLATFORM, ex + sgn * 0.12 - (0.0 if sgn > 0 else 0.5), ex + sgn * 0.12 + (0.5 if sgn > 0 else 0.0), 0.0, 0.62, z0 - 0.1, z1 + 0.1, skip=("-y",))
    # west end railing
    for z in (-1.65, -0.85, -0.05, 0.75, 1.55):
        b.box(STEEL, x0 + 0.25, x0 + 0.35, ISLAND_Y, ISLAND_Y + 0.95, z - 0.04, z + 0.04)
    b.beam(SL, (x0 + 0.3, ISLAND_Y + 0.92, z0 + 0.1), (x0 + 0.3, ISLAND_Y + 0.92, z1 - 0.1), 0.06, 0.06)
    b.beam(SL, (x0 + 0.3, ISLAND_Y + 0.5, z0 + 0.1), (x0 + 0.3, ISLAND_Y + 0.5, z1 - 0.1), 0.05, 0.05)
    # east end railing only outside the footbridge stair landing (stairs land z -1.5..0.5)
    for z in (-1.7, 1.1, 1.7):
        b.box(STEEL, x1 - 0.35, x1 - 0.25, ISLAND_Y, ISLAND_Y + 0.95, z - 0.04, z + 0.04)
    b.beam(SL, (x1 - 0.3, ISLAND_Y + 0.92, 0.55), (x1 - 0.3, ISLAND_Y + 0.92, z1 - 0.1), 0.06, 0.06)
    b.beam(SL, (x1 - 0.3, ISLAND_Y + 0.92, z0 + 0.1), (x1 - 0.3, ISLAND_Y + 0.92, -1.6), 0.06, 0.06)

    # benches
    for bx in (-8.0, -3.2, 1.4, 6.9):
        bench(b, bx, -1.0)
    bench(b, 7.9, 1.1, facing=-1.0)

    # lamp posts (bulb positions reported to three.js)
    for lx in (-6.5, -1.0, 4.0, 8.4):
        lamp_post(b, lx, 0.0, ISLAND_Y, 2.62, arm_dz=0.36)

    # luggage / crates
    for (cx, cz, sx, sy, sz, mat) in (
        (-10.3, 1.15, 0.62, 0.5, 0.46, WOOD),
        (-10.3, 0.55, 0.5, 0.36, 0.42, AWNING),
        (-9.55, 1.2, 0.42, 0.4, 0.42, SL),
        (0.3, -1.45, 0.55, 0.42, 0.4, WOOD),
        (0.9, -1.5, 0.4, 0.3, 0.36, AWNING),
        (8.9, 1.35, 0.6, 0.46, 0.44, SL),
    ):
        b.box(mat, cx - sx / 2, cx + sx / 2, ISLAND_Y, ISLAND_Y + sy, cz - sz / 2, cz + sz / 2)
        b.box(SL, cx - sx / 2 - 0.02, cx + sx / 2 + 0.02, ISLAND_Y + sy * 0.6, ISLAND_Y + sy * 0.6 + 0.04, cz - sz / 2 - 0.02, cz + sz / 2 + 0.02)

    # tea kiosk at x ~ -8, z ~ +0.8
    kx0, kx1, kz0, kz1 = -9.2, -6.8, 0.05, 1.55
    ktop = 3.35
    b.box(MDARK, kx0, kx1, ISLAND_Y, ktop, kz0, kz1)
    b.box(SL, kx0 - 0.08, kx1 + 0.08, ISLAND_Y, ISLAND_Y + 0.18, kz0 - 0.06, kz1 + 0.14)
    # serving counter + warm opening on +z
    b.box(WOOD, kx0 - 0.06, kx1 + 0.06, 2.02, 2.1, kz1, kz1 + 0.24)
    b.box(WIN_WARM, kx0 + 0.32, kx1 - 0.32, 2.14, 2.82, kz1 - 0.02, kz1 + 0.04)
    for mx in (-8.5, -8.0, -7.5):
        b.box(WOOD, mx - 0.035, mx + 0.035, 2.1, 2.86, kz1, kz1 + 0.075)
    b.box(WOOD, kx0 + 0.28, kx1 - 0.28, 2.46, 2.52, kz1, kz1 + 0.07)
    # small side serving hatch on +x
    b.box(WIN_DIM, kx1, kx1 + 0.04, 2.16, 2.78, 0.45, 1.15)
    # striped warm awning sloping out over the platform
    strips = 8
    sw = (kx1 - kx0 + 0.56) / strips
    for i in range(strips):
        sx0 = kx0 - 0.28 + i * sw
        sx1 = sx0 + sw
        mat = AWNING if i % 2 == 0 else AWNING_LT
        cx = (sx0 + sx1) * 0.5
        b.beam(mat, (cx, ktop - 0.02, kz1 + 0.04), (cx, ktop - 0.42, kz1 + 0.95), sw - 0.015, 0.045)
        b.box(mat, sx0, sx1 - 0.015, ktop - 0.68, ktop - 0.42, kz1 + 0.9, kz1 + 0.95)
    # awning side ribs + front bar
    b.beam(STEEL, (kx0 - 0.3, ktop - 0.42, kz1 + 0.93), (kx1 + 0.3, ktop - 0.42, kz1 + 0.93), 0.05, 0.06)
    # tea sign above the awning + chimney pipe
    b.box(MDARK, kx0 + 0.45, kx0 + 1.55, ktop + 0.12, ktop + 0.52, kz1 - 0.12, kz1 + 0.02)
    b.box(WIN_WARM, kx0 + 0.55, kx0 + 1.45, ktop + 0.2, ktop + 0.44, kz1 + 0.02, kz1 + 0.05)
    b.cyl(STEEL, (kx1 - 0.4, ktop, kz0 + 0.4), (kx1 - 0.4, ktop + 1.15, kz0 + 0.4), 0.09, 0.09, seg=6)
    # hanging kettle-lamp under awning
    b.cyl(LAMP, (kx1 - 0.5, 2.72, kz1 + 0.5), (kx1 - 0.5, 2.9, kz1 + 0.5), 0.08, 0.08, seg=6)

    # platform number board on posts (open platform, visible from default camera)
    px_c, pz_c = 5.8, 0.0
    b.box(STEEL, px_c - 0.9, px_c + 0.9, 2.11, 2.69, pz_c - 0.06, pz_c + 0.06)
    for post_x in (px_c - 0.74, px_c + 0.74):
        b.box(STEEL, post_x - 0.045, post_x + 0.045, ISLAND_Y, 2.2, pz_c - 0.045, pz_c + 0.045)
    b.box(SL, px_c - 0.5, px_c + 0.5, 2.68, 2.73, pz_c - 0.035, pz_c + 0.035)
    b.box(LAMP, px_c - 0.38, px_c + 0.38, 2.68, 2.71, pz_c - 0.075, pz_c + 0.075)
    uv_plane(b, DYN_PLATFORM, (px_c, 2.4, pz_c + 0.062), (0, 0, 1), SIGN_PLATFORM_W / 2, SIGN_PLATFORM_H / 2)
    uv_plane(b, DYN_PLATFORM, (px_c, 2.4, pz_c - 0.062), (0, 0, -1), SIGN_PLATFORM_W / 2, SIGN_PLATFORM_H / 2)

    # platform number board hanging from the canopy east edge (faces +-x)
    bx_c, by_c, bz_c = -1.93, 3.55, 0.4
    b.box(STEEL, bx_c - 0.055, bx_c + 0.055, by_c - 0.28, by_c + 0.28, bz_c - 0.93, bz_c + 0.93)
    for rod_z in (bz_c - 0.7, bz_c + 0.7):
        b.box(SL, bx_c - 0.025, bx_c + 0.025, by_c + 0.28, 4.72, rod_z - 0.025, rod_z + 0.025)
    b.box(SL, bx_c - 0.06, bx_c + 0.06, 4.68, 4.74, bz_c - 0.9, bz_c + 0.9)
    uv_plane(b, DYN_PLATFORM, (bx_c + 0.062, by_c, bz_c), (1, 0, 0), SIGN_PLATFORM_W / 2, SIGN_PLATFORM_H / 2)
    uv_plane(b, DYN_PLATFORM, (bx_c - 0.062, by_c, bz_c), (-1, 0, 0), SIGN_PLATFORM_W / 2, SIGN_PLATFORM_H / 2)


def build_canopy(b):
    x0, x1 = -11.3, -1.7
    eave_z = 2.45
    ridge_y, eave_y = 5.38, 4.86
    # two pitched roof slabs (convex quads extruded along x)
    for sgn in (1.0, -1.0):
        prof = [
            (ridge_y, sgn * 0.0),
            (ridge_y - 0.12, sgn * 0.02),
            (eave_y - 0.09, sgn * eave_z),
            (eave_y, sgn * eave_z),
        ]
        if sgn < 0:
            prof = [(y, z) for (y, z) in prof][::-1]  # keep convex ordering sane; hints fix winding
        b.prism(ROOF, prof, 0, x0, x1)
    # ridge cap
    b.beam(SL, (x0, ridge_y + 0.02, 0.0), (x1, ridge_y + 0.02, 0.0), 0.24, 0.1)
    # longitudinal eaves beams / gutter
    for sgn in (1.0, -1.0):
        b.beam(SL, (x0, eave_y - 0.04, sgn * eave_z), (x1, eave_y - 0.04, sgn * eave_z), 0.1, 0.16)
        # purlins half way up each slope
        b.beam(STEEL, (x0, (ridge_y + eave_y) * 0.5 - 0.04, sgn * eave_z * 0.5), (x1, (ridge_y + eave_y) * 0.5 - 0.04, sgn * eave_z * 0.5), 0.08, 0.1)
    # columns, brackets and trusses
    col_x = [-10.8, -8.2, -5.6, -3.0]
    for cx in col_x:
        for sgn in (1.0, -1.0):
            cz = sgn * 1.72
            b.box(SL, cx - 0.2, cx + 0.2, ISLAND_Y, ISLAND_Y + 0.14, cz - 0.2, cz + 0.2)
            b.box(STEEL, cx - 0.085, cx + 0.085, ISLAND_Y + 0.14, 4.58, cz - 0.085, cz + 0.085)
            # capital bracket up to the rafter
            b.beam(STEEL, (cx, 4.52, cz), (cx, 5.02, sgn * 0.95), 0.08, 0.1)
            b.beam(STEEL, (cx, 4.22, cz), (cx, 4.52, sgn * 1.35), 0.06, 0.07)
        # tie beam + king strut across platform
        b.beam(STEEL, (cx, 4.5, -1.72), (cx, 4.5, 1.72), 0.09, 0.12)
        b.beam(STEEL, (cx, 4.5, 0.0), (cx, 5.2, 0.0), 0.08, 0.08)
        b.beam(STEEL, (cx, 4.5, -0.85), (cx, 5.1, -0.45), 0.06, 0.06)
        b.beam(STEEL, (cx, 4.5, 0.85), (cx, 5.1, 0.45), 0.06, 0.06)
    # longitudinal beam connecting column heads (both sides)
    for sgn in (1.0, -1.0):
        b.beam(STEEL, (-10.8, 4.56, sgn * 1.72), (-3.0, 4.56, sgn * 1.72), 0.1, 0.12)
    # end bay X bracing
    for (xa, xb) in ((-10.8, -8.2), (-5.6, -3.0)):
        for sgn in (1.0, -1.0):
            cz = sgn * 1.72
            b.beam(SL, (xa, 1.35, cz), (xb, 4.3, cz), 0.045, 0.045)
            b.beam(SL, (xa, 4.3, cz), (xb, 1.35, cz), 0.045, 0.045)
    # warm linear under-lights below the ridge
    for lx in (-10.0, -8.0, -6.0, -4.0, -2.5):
        b.box(LAMP, lx - 0.46, lx + 0.46, 4.36, 4.4, -0.09, 0.09)
        b.box(STEEL, lx - 0.5, lx + 0.5, 4.4, 4.44, -0.13, 0.13)
        for rx in (lx - 0.35, lx + 0.35):
            b.box(STEEL, rx - 0.015, rx + 0.015, 4.44, 4.5, -0.015, 0.015)


# ------------------------------------------------------------------ station building


def build_station_building(b, rng):
    x0, x1, zf, zb = BLD_X0, BLD_X1, Z_FRONT, Z_BACK
    # plinth + main two-storey mass
    b.box(MDARK, x0 - 0.16, x1 + 0.16, 0.0, 1.0, zf - 0.16, zb + 0.16, skip=("-y",))
    b.box(MASONRY, x0, x1, 1.0, 7.5, zf, zb, skip=("-y", "+y"))
    # string course and cornice
    b.box(SL, x0 - 0.14, x1 + 0.14, 4.26, 4.46, zf - 0.12, zb + 0.12)
    b.box(MDARK, x0 - 0.26, x1 + 0.26, 7.5, 7.86, zf - 0.24, zb + 0.24)
    b.box(SL, x0 - 0.3, x1 + 0.3, 7.86, 7.98, zf - 0.28, zb + 0.28)
    # parapet
    ptop = 8.42
    b.box(MDARK, x0 - 0.16, x1 + 0.16, 7.98, ptop, zf - 0.14, zf + 0.14)
    b.box(MDARK, x0 - 0.16, x1 + 0.16, 7.98, ptop, zb - 0.14, zb + 0.14)
    b.box(MDARK, x0 - 0.14, x0 + 0.14, 7.98, ptop, zf, zb)
    b.box(MDARK, x1 - 0.14, x1 + 0.14, 7.98, ptop, zf, zb)
    b.box(SL, x0 - 0.2, x1 + 0.2, ptop, ptop + 0.08, zf - 0.18, zf + 0.18)
    b.box(SL, x0 - 0.2, x1 + 0.2, ptop, ptop + 0.08, zb - 0.18, zb + 0.18)
    b.box(SL, x0 - 0.18, x0 + 0.18, ptop, ptop + 0.08, zf, zb)
    b.box(SL, x1 - 0.18, x1 + 0.18, ptop, ptop + 0.08, zf, zb)

    # pilasters on both long facades
    for sgn, face in ((1.0, "-z"), (1.0, "+z")):
        for px in (-8.75, -5.85, 5.85, 8.75):
            face_box(b, MDARK, face, px - 0.26, px + 0.26, 1.0, 7.5, 0.0, 0.1)
            face_box(b, SL, face, px - 0.31, px + 0.31, 7.28, 7.44, 0.08, 0.16)
    # pilasters on side walls
    for face in ("-x", "+x"):
        for pz in (15.72, 17.3, 18.88):
            face_box(b, MDARK, face, pz - 0.24, pz + 0.24, 1.0, 7.5, 0.0, 0.1)

    # ---- windows ----
    # platform-facing (-z)
    for u in (-7.2, -4.4, 4.4, 7.2):
        arch_window(b, "-z", u, 1.65, 1.5, 2.6, pick_glass(rng, 0.74, 0.15))
    for u in (-7.2, -4.4, 4.4, 7.2):
        arch_window(b, "-z", u, 4.85, 1.3, 2.05, pick_glass(rng, 0.62, 0.2))
    # south / forecourt (+z)
    for u in (-7.2, -4.4, 4.4, 7.2):
        arch_window(b, "+z", u, 1.65, 1.5, 2.6, pick_glass(rng, 0.7, 0.18))
    for u in (-7.2, -4.4, -2.42, 2.42, 4.4, 7.2):
        w = 1.0 if abs(u) < 3.0 else 1.3
        arch_window(b, "+z", u, 4.85, w, 2.05, pick_glass(rng, 0.65, 0.2))
    # side walls
    for face in ("-x", "+x"):
        for u in (16.35, 18.25):
            arch_window(b, face, u, 1.65, 1.4, 2.5, pick_glass(rng, 0.62, 0.2))
        arch_window(b, face, 18.25, 4.85, 1.2, 2.0, pick_glass(rng, 0.6, 0.22))
        if face == "-x":
            arch_window(b, face, 16.35, 4.85, 1.2, 2.0, pick_glass(rng, 0.7, 0.2))

    # ---- hipped roof above the parapet ----
    ey = ptop + 0.02
    ix, iz = 0.5, zf + 0.5
    ex0, ex1, ez0, ez1 = x0 - 0.05, x1 + 0.05, zf - 0.05, zb + 0.05
    ridge_y = 9.55
    rx0, rx1, rz = -5.4, 5.4, (zf + zb) * 0.5
    b.poly(ROOF, [(ex0, ey, ez0), (ex1, ey, ez0), (rx1, ridge_y, rz), (rx0, ridge_y, rz)], hint=(0, 0.9, -0.45))
    b.poly(ROOF, [(ex1, ey, ez1), (ex0, ey, ez1), (rx0, ridge_y, rz), (rx1, ridge_y, rz)], hint=(0, 0.9, 0.45))
    b.poly(ROOF, [(ex0, ey, ez1), (ex0, ey, ez0), (rx0, ridge_y, rz)], hint=(-0.5, 0.85, 0))
    b.poly(ROOF, [(ex1, ey, ez0), (ex1, ey, ez1), (rx1, ridge_y, rz)], hint=(0.5, 0.85, 0))
    b.beam(SL, (rx0, ridge_y + 0.03, rz), (rx1, ridge_y + 0.03, rz), 0.16, 0.12)
    # chimneys + roof vents
    for cx in (-6.2, 6.2):
        b.box(MDARK, cx - 0.34, cx + 0.34, 8.9, 10.35, rz + 0.35, rz + 1.05)
        b.box(SL, cx - 0.42, cx + 0.42, 10.35, 10.5, rz + 0.27, rz + 1.13)
    for vx in (-2.4, 2.4):
        b.box(STEEL, vx - 0.18, vx + 0.18, 9.15, 9.55, rz - 0.2, rz + 0.2)
        b.box(SL, vx - 0.26, vx + 0.26, 9.55, 9.64, rz - 0.28, rz + 0.28)

    # ---- clock tower (protrudes 0.4 m on the platform side, flush on +z) ----
    tx = 1.8
    b.box(MASONRY, -tx, tx, 0.0, 11.5, TOWER_Z0, TOWER_Z1, skip=("-y",))
    b.box(MDARK, -tx - 0.14, tx + 0.14, 0.0, 0.85, TOWER_Z0 - 0.14, TOWER_Z1 + 0.1, skip=("-y",))
    for sgn, zplane in ((-1.0, TOWER_Z0), (1.0, TOWER_Z1)):
        for px in (-1.58, 1.58):
            if sgn < 0:
                b.box(MDARK, px - 0.16, px + 0.16, 7.6, 11.5, zplane - 0.05, zplane)
            else:
                b.box(MDARK, px - 0.16, px + 0.16, 7.6, 11.5, zplane, zplane + 0.05)
        for (ya, yb) in ((8.66, 8.78), (11.2, 11.32)):
            if sgn < 0:
                b.box(SL, -tx - 0.06, tx + 0.06, ya, yb, zplane - 0.09, zplane)
            else:
                b.box(SL, -tx - 0.06, tx + 0.06, ya, yb, zplane, zplane + 0.09)
    # tower slit windows below the roof line
    for sgn in (-1.0, 1.0):
        for wx in (-1.05, 1.05):
            if sgn < 0:
                b.box(WIN_DARK, wx - 0.17, wx + 0.17, 5.7, 7.15, TOWER_Z0 - 0.035, TOWER_Z0)
                b.box(SL, wx - 0.24, wx - 0.17, 5.6, 7.25, TOWER_Z0 - 0.07, TOWER_Z0)
                b.box(SL, wx + 0.17, wx + 0.24, 5.6, 7.25, TOWER_Z0 - 0.07, TOWER_Z0)
                b.box(SL, wx - 0.24, wx + 0.24, 7.2, 7.3, TOWER_Z0 - 0.09, TOWER_Z0)
            else:
                b.box(WIN_DARK, wx - 0.17, wx + 0.17, 5.7, 7.15, TOWER_Z1, TOWER_Z1 + 0.035)
                b.box(SL, wx - 0.24, wx - 0.17, 5.6, 7.25, TOWER_Z1, TOWER_Z1 + 0.07)
                b.box(SL, wx + 0.17, wx + 0.24, 5.6, 7.25, TOWER_Z1, TOWER_Z1 + 0.07)
                b.box(SL, wx - 0.24, wx + 0.24, 7.2, 7.3, TOWER_Z1, TOWER_Z1 + 0.09)
    # station name boards (dynamic): centre y = 8.2
    b.box(SL, -1.72, 1.72, 7.8, 8.6, TOWER_Z0 - 0.06, TOWER_Z0)
    uv_plane(b, DYN_STATION, (0.0, 8.2, TOWER_Z0 - 0.07), (0, 0, -1), SIGN_STATION_W / 2, SIGN_STATION_H / 2)
    b.box(LAMP, -1.4, 1.4, 8.64, 8.7, TOWER_Z0 - 0.16, TOWER_Z0 - 0.04)
    b.box(SL, -1.72, 1.72, 7.8, 8.6, TOWER_Z1, TOWER_Z1 + 0.2)
    uv_plane(b, DYN_STATION, (0.0, 8.2, TOWER_Z1 + 0.21), (0, 0, 1), SIGN_STATION_W / 2, SIGN_STATION_H / 2)
    b.box(LAMP, -1.4, 1.4, 8.64, 8.7, TOWER_Z1 + 0.18, TOWER_Z1 + 0.3)
    # clock bezels + dynamic dial planes at CLOCK_Y
    b.ring_z(SL, 0.0, CLOCK_Y, TOWER_Z0 - 0.14, TOWER_Z0 + 0.02, CLOCK_R, CLOCK_R + 0.17, seg=28)
    b.ring_z(MDARK, 0.0, CLOCK_Y, TOWER_Z0 - 0.16, TOWER_Z0 - 0.1, CLOCK_R + 0.17, CLOCK_R + 0.25, seg=28)
    b.disc_uv(DYN_CLOCK, (0.0, CLOCK_Y, TOWER_Z0 - 0.155), (-1.0, 0.0, 0.0), (0.0, 1.0, 0.0), CLOCK_R)
    b.ring_z(SL, 0.0, CLOCK_Y, TOWER_Z1 - 0.02, TOWER_Z1 + 0.14, CLOCK_R, CLOCK_R + 0.17, seg=28)
    b.ring_z(MDARK, 0.0, CLOCK_Y, TOWER_Z1 + 0.1, TOWER_Z1 + 0.16, CLOCK_R + 0.17, CLOCK_R + 0.25, seg=28)
    b.disc_uv(DYN_CLOCK, (0.0, CLOCK_Y, TOWER_Z1 + 0.155), (1.0, 0.0, 0.0), (0.0, 1.0, 0.0), CLOCK_R)
    # small hood over each clock
    for sgn, zc in ((-1.0, TOWER_Z0), (1.0, TOWER_Z1)):
        if sgn < 0:
            b.box(MDARK, -1.25, 1.25, CLOCK_Y + CLOCK_R + 0.26, CLOCK_Y + CLOCK_R + 0.4, zc - 0.3, zc)
            for px in (-1.1, 1.1):
                b.box(SL, px - 0.07, px + 0.07, CLOCK_Y + 0.3, CLOCK_Y + CLOCK_R + 0.28, zc - 0.3, zc)
        else:
            b.box(MDARK, -1.25, 1.25, CLOCK_Y + CLOCK_R + 0.26, CLOCK_Y + CLOCK_R + 0.4, zc, zc + 0.3)
            for px in (-1.1, 1.1):
                b.box(SL, px - 0.07, px + 0.07, CLOCK_Y + 0.3, CLOCK_Y + CLOCK_R + 0.28, zc, zc + 0.3)
    # tower cornice, belfry, dome and finial (spire top = 14.2 m)
    b.box(MDARK, -2.05, 2.05, 11.5, 11.84, TOWER_Z0 - 0.26, TOWER_Z1 + 0.24)
    b.box(SL, -2.15, 2.15, 11.84, 11.96, TOWER_Z0 - 0.36, TOWER_Z1 + 0.34)
    b.box(MASONRY, -1.42, 1.42, 11.96, 12.86, TOWER_Z0 + 0.35, TOWER_Z1 - 0.35)
    for cx in (-1.35, 1.35):
        for cz in (TOWER_Z0 + 0.42, TOWER_Z1 - 0.42):
            b.box(SL, cx - 0.1, cx + 0.1, 11.96, 12.88, cz - 0.1, cz + 0.1)
    for sgn, zf2 in ((1.0, TOWER_Z0 + 0.31), (-1.0, TOWER_Z1 - 0.31)):
        for lx in (-0.76, 0.0, 0.76):
            if sgn > 0:
                b.box(WIN_DIM, lx - 0.16, lx + 0.16, 12.14, 12.68, zf2, zf2 + 0.05)
            else:
                b.box(WIN_DIM, lx - 0.16, lx + 0.16, 12.14, 12.68, zf2 - 0.05, zf2)
    tcz = (TOWER_Z0 + TOWER_Z1) * 0.5
    b.cyl(ROOF, (0.0, 12.86, tcz), (0.0, 13.46, tcz), 1.68, 0.46, seg=8)
    b.cyl(SL, (0.0, 13.46, tcz), (0.0, 13.74, tcz), 0.28, 0.18, seg=8)
    b.ico(SL, 0.0, 13.82, tcz, 0.18, 0.18, 0.18)
    b.cyl(SL, (0.0, 13.94, tcz), (0.0, 14.2, tcz), 0.032, 0.02, seg=5)
    b.beam(SL, (-0.3, 14.06, tcz), (0.3, 14.06, tcz), 0.045, 0.045)

    # ---- platform-side portal (tower base, -z) ----
    b.box(PLATFORM, -1.6, 1.6, 0.0, 0.22, 13.7, TOWER_Z0, skip=("-y",))
    b.box(PLATFORM, -1.4, 1.4, 0.0, 0.44, 14.25, TOWER_Z0, skip=("-y",))
    b.box(MDARK, -1.02, 1.02, 0.44, 3.0, TOWER_Z0 - 0.06, TOWER_Z0)
    b.box(WIN_DARK, -0.8, 0.8, 0.44, 2.5, TOWER_Z0 - 0.075, TOWER_Z0 - 0.02)
    b.box(WIN_WARM, -0.8, 0.8, 2.56, 2.92, TOWER_Z0 - 0.075, TOWER_Z0 - 0.02)
    b.box(SL, -0.04, 0.04, 0.44, 2.5, TOWER_Z0 - 0.085, TOWER_Z0 - 0.05)
    awn_y0, awn_y1 = 3.72, 3.3
    prof_yz = [(awn_y1, TOWER_Z0 - 1.04), (awn_y1 + 0.07, TOWER_Z0 - 1.04),
               (awn_y0 + 0.07, TOWER_Z0 - 0.02), (awn_y0, TOWER_Z0 - 0.02)]
    b.prism(ROOF, prof_yz, 0, -2.0, 2.0)
    b.box(SL, -2.06, 2.06, awn_y1 - 0.16, awn_y1 - 0.02, TOWER_Z0 - 1.1, TOWER_Z0 - 1.0)
    for px in (-1.82, 1.82):
        b.box(STEEL, px - 0.085, px + 0.085, 0.0, awn_y1, TOWER_Z0 - 1.02, TOWER_Z0 - 0.85)
    b.beam(STEEL, (-1.82, 2.7, TOWER_Z0), (-1.82, awn_y1 - 0.05, TOWER_Z0 - 0.9), 0.06, 0.07)
    b.beam(STEEL, (1.82, 2.7, TOWER_Z0), (1.82, awn_y1 - 0.05, TOWER_Z0 - 0.9), 0.06, 0.07)
    b.box(LAMP, -1.0, -0.4, awn_y1 - 0.08, awn_y1 - 0.02, TOWER_Z0 - 0.6, TOWER_Z0 - 0.46)
    b.box(LAMP, 0.4, 1.0, awn_y1 - 0.08, awn_y1 - 0.02, TOWER_Z0 - 0.6, TOWER_Z0 - 0.46)

    # ---- forecourt entrance (+z) ----
    b.box(PLATFORM, -2.6, 2.6, 0.0, 0.5, Z_BACK, Z_BACK + 0.75, skip=("-y",))
    for i in range(4):
        top = 0.5 - 0.125 * (i + 1)
        if top <= 0.01:
            break
        b.box(PLATFORM, -2.9, 2.9, 0.0, top, Z_BACK + 0.75 + i * 0.42, Z_BACK + 0.75 + (i + 1) * 0.42, skip=("-y",))
    b.box(MDARK, -1.45, 1.45, 0.5, 3.55, Z_BACK - 0.02, Z_BACK + 0.07)
    b.box(WIN_DARK, -1.15, 1.15, 0.5, 3.0, Z_BACK + 0.07, Z_BACK + 0.1)
    b.box(WIN_WARM, -1.15, 1.15, 3.08, 3.46, Z_BACK + 0.07, Z_BACK + 0.1)
    b.box(SL, -0.045, 0.045, 0.5, 3.0, Z_BACK + 0.06, Z_BACK + 0.12)
    steps = 10
    aw_x0, aw_x1 = -3.1, 3.1
    sw = (aw_x1 - aw_x0) / steps
    for i in range(steps):
        mat = AWNING if i % 2 == 0 else AWNING_LT
        cx = aw_x0 + (i + 0.5) * sw
        b.beam(mat, (cx, 4.66, Z_BACK + 0.02), (cx, 4.12, Z_BACK + 1.95), sw - 0.015, 0.05)
        b.box(mat, aw_x0 + i * sw, aw_x0 + (i + 1) * sw - 0.015, 3.88, 4.12, Z_BACK + 1.9, Z_BACK + 1.96)
    b.beam(SL, (aw_x0, 4.12, Z_BACK + 1.93), (aw_x1, 4.12, Z_BACK + 1.93), 0.06, 0.07)
    for px in (-2.85, 2.85):
        b.box(STEEL, px - 0.07, px + 0.07, 0.08, 4.12, Z_BACK + 1.86, Z_BACK + 2.0)
        b.beam(STEEL, (px, 3.4, Z_BACK), (px, 4.1, Z_BACK + 1.85), 0.06, 0.07)
    b.box(LAMP, -0.55, -0.15, 4.0, 4.05, Z_BACK + 0.9, Z_BACK + 1.2)
    b.box(LAMP, 0.15, 0.55, 4.0, 4.05, Z_BACK + 0.9, Z_BACK + 1.2)

    # ---- forecourt: paving, planters, lamps, path ----
    b.box(PLATFORM, -13.5, 13.5, 0.0, 0.07, Z_BACK + 0.15, Z_BACK + 8.9, skip=("-y",))
    b.box(PLATFORM, -2.4, 2.4, 0.0, 0.06, Z_BACK + 8.9, Z_BACK + 20.9, skip=("-y",))
    pl_z0, pl_z1 = Z_BACK + 2.1, Z_BACK + 2.95
    for (px0, px1, hx0, hx1) in ((-12.6, -4.2, -12.3, -4.5), (4.2, 12.6, 4.5, 12.3)):
        b.box(MDARK, px0, px1, 0.07, 0.6, pl_z0, pl_z1)
        b.box(SL, px0 - 0.06, px1 + 0.06, 0.6, 0.67, pl_z0 - 0.06, pl_z1 + 0.06)
        b.box(TREE, hx0, hx1, 0.67, 1.18, pl_z0 + 0.14, pl_z1 - 0.15)
        b.box(TREE_LT, hx0 + 0.3, hx1 - 0.3, 1.18, 1.36, pl_z0 + 0.28, pl_z1 - 0.29)
    for lx, lz in ((-3.6, Z_BACK + 4.6), (3.6, Z_BACK + 4.6), (-10.6, Z_BACK + 7.4), (10.6, Z_BACK + 7.4)):
        lamp_post(b, lx, lz, 0.07, 3.75, arm_dz=0.0)
        b.beam(STEEL, (lx - 0.3, 3.68, lz), (lx + 0.3, 3.68, lz), 0.055, 0.055)
        for dx in (-0.3, 0.3):
            b.box(STEEL, lx + dx - 0.15, lx + dx + 0.15, 3.52, 3.66, lz - 0.15, lz + 0.15)
            b.box(LAMP, lx + dx - 0.1, lx + dx + 0.1, 3.4, 3.52, lz - 0.1, lz + 0.1)
    for side in (-1.0, 1.0):
        for i in range(5):
            bz = Z_BACK + 9.6 + i * 2.6
            b.cyl(SL, (side * 2.85, 0.06, bz), (side * 2.85, 0.72, bz), 0.08, 0.06, seg=6)
            b.box(LAMP, side * 2.85 - 0.06, side * 2.85 + 0.06, 0.72, 0.82, bz - 0.06, bz + 0.06)
    for side in (-1.0, 1.0):
        b.box(MDARK, side * 2.05 - 0.12, side * 2.05 + 0.12, 0.06, 0.62, Z_BACK + 9.0, Z_BACK + 19.4)

    # ---- side annexes (closed low volumes seen on orbit) ----
    # east annex (single storey; the link corridor passes above its roof)
    b.box(MASONRY, BLD_X1, 12.6, 0.0, 4.15, 16.1, 17.7, skip=("-y",))
    b.box(MDARK, BLD_X1 - 0.05, 12.7, 4.15, 4.42, 16.0, 17.8)
    b.box(ROOF, BLD_X1 + 0.08, 12.78, 4.42, 4.62, 16.1, 17.72)
    b.box(WIN_DIM, 12.6, 12.64, 1.5, 3.0, 16.4, 17.3)
    b.box(WIN_DARK, 10.1, 11.4, 1.6, 3.1, 17.7, 17.74)
    # west annex (stores) with a mono-pitch roof leaning against the main wall
    b.box(MASONRY, -12.6, BLD_X0, 0.0, 3.5, 16.0, 17.7, skip=("-y",))
    b.box(SL, -12.72, BLD_X0 + 0.05, 3.46, 3.6, 15.9, 17.8)
    b.prism(ROOF, [(-12.95, 3.5), (-8.85, 3.9), (-8.85, 4.04), (-12.95, 3.66)], 2, 15.85, 17.9)
    b.box(WIN_DIM, -12.64, -12.6, 1.4, 2.7, 16.5, 17.3)
    b.box(MDARK, -11.7, -10.4, 0.0, 2.5, 17.7, 17.78)

def build_footbridge(b, rng):
    x0, x1 = FOB_X0, FOB_X1
    z0, z1 = FOB_Z0, FOB_Z1
    deck = FOB_DECK
    # deck slab + edge kerbs + longitudinal girders
    b.box(STEEL, x0, x1, deck - 0.24, deck, z0, z1, skip=("+y",))
    b.box(SL, x0 + 0.12, x1 - 0.12, deck, deck + 0.02, z0 + 0.05, z1 - 0.05, skip=("-y",))
    for side_x in (x0 + 0.06, x1 - 0.06):
        b.box(SL, side_x - 0.08, side_x + 0.08, deck - 0.3, deck + 0.06, z0, z1)
    for gx in (x0 + 0.45, x1 - 0.45):
        b.box(STEEL, gx - 0.12, gx + 0.12, deck - 0.55, deck - 0.24, z0, z1)

    # support bents (placed between tracks / off the platform footprint)
    for bent_z in (-9.0, -1.0, 2.75, 6.9):
        for cx in (x0 + 0.25, x1 - 0.25):
            b.box(MDARK, cx - 0.24, cx + 0.24, 0.0, 0.35, bent_z - 0.24, bent_z + 0.24, skip=("-y",))
            b.box(STEEL, cx - 0.14, cx + 0.14, 0.35, deck - 0.55, bent_z - 0.14, bent_z + 0.14)
        b.box(STEEL, x0 + 0.11, x1 - 0.11, deck - 0.78, deck - 0.55, bent_z - 0.16, bent_z + 0.16)
        b.beam(SL, (x0 + 0.25, 0.8, bent_z), (x1 - 0.25, deck - 1.05, bent_z), 0.055, 0.055)
        b.beam(SL, (x0 + 0.25, deck - 1.05, bent_z), (x1 - 0.25, 0.8, bent_z), 0.055, 0.055)
        for cx, sgn in ((x0 + 0.25, 1.0), (x1 - 0.25, -1.0)):
            b.beam(SL, (cx, deck - 1.15, bent_z), (cx + sgn * 0.55, deck - 0.55, bent_z), 0.06, 0.07)

    # ---- side walls, lit strip windows and lattice parapet ----
    wall_h = 0.62
    strip_y0, strip_y1 = deck + wall_h, deck + wall_h + 0.72
    eave = FOB_EAVE
    ridge = FOB_RIDGE
    xc = (x0 + x1) * 0.5
    openings = {x0: [(-1.7, 0.65), (-10.6, -8.55)], x1: []}

    def side_panels(side_x, outward):
        cuts = [z0]
        for (oa, ob) in openings.get(side_x, []):
            cuts.extend([oa, ob])
        cuts.append(z1)
        spans = []
        for i in range(0, len(cuts), 2):
            spans.append((cuts[i], cuts[i + 1]))
        for (za, zb) in spans:
            span_len = zb - za
            if span_len < 0.2:
                continue
            b.box(STEEL, side_x - 0.06, side_x + 0.06, deck, deck + wall_h, za, zb)
            b.box(SL, side_x - 0.09, side_x + 0.09, deck + wall_h - 0.05, deck + wall_h + 0.02, za, zb)
            px0 = side_x - 0.03
            b.box(WIN_WARM, px0, px0 + 0.06, strip_y0, strip_y1, za + 0.08, zb - 0.08)
            n = max(1, int(round(span_len / 0.62)))
            for i in range(n + 1):
                mz = za + (zb - za) * i / n
                b.box(STEEL, side_x - 0.075, side_x + 0.075, strip_y0 - 0.02, strip_y1 + 0.03, mz - 0.035, mz + 0.035)
            b.beam(STEEL, (side_x, strip_y1 + 0.06, za), (side_x, strip_y1 + 0.06, zb), 0.09, 0.08)
            b.beam(STEEL, (side_x, eave - 0.06, za), (side_x, eave - 0.06, zb), 0.09, 0.1)
            for i in range(n):
                ba = za + (zb - za) * i / n
                bb = za + (zb - za) * (i + 1) / n
                b.beam(SL, (side_x, strip_y1 + 0.08, ba), (side_x, eave - 0.1, bb), 0.045, 0.045)
                b.beam(SL, (side_x, eave - 0.1, ba), (side_x, strip_y1 + 0.08, bb), 0.045, 0.045)
            b.box(SL, side_x - 0.08, side_x + 0.08, deck + 0.04, deck + 0.12, za, zb)

    side_panels(x0, -1.0)
    side_panels(x1, 1.0)

    # portal frames + roof
    frame_z = [-10.4, -7.8, -5.0, -2.2, 0.6, 3.4, 6.2, 9.0]
    for fz in frame_z:
        for sx in (x0, x1):
            b.box(STEEL, sx - 0.1, sx + 0.1, deck, eave, fz - 0.1, fz + 0.1)
        b.beam(SL, (x0, eave, fz), (xc, ridge, fz), 0.12, 0.14)
        b.beam(SL, (x1, eave, fz), (xc, ridge, fz), 0.12, 0.14)
        b.beam(SL, (x0 + 0.5, eave - 0.35, fz), (x1 - 0.5, eave - 0.35, fz), 0.08, 0.09)
        b.beam(STEEL, (xc, eave - 0.35, fz), (xc, ridge - 0.06, fz), 0.08, 0.09)
    # roof slabs (convex prisms along z; axis z profiles are (x, y))
    zr0, zr1 = z0 - 0.35, z1 + 0.3
    for sgn in (-1.0, 1.0):
        xout = (x1 if sgn > 0 else x0) + sgn * 0.42
        prof = [
            (xc, ridge + 0.05),
            (xout, eave + 0.06),
            (xout, eave - 0.02),
            (xc, ridge - 0.08),
        ]
        b.prism(ROOF, prof, 2, zr0, zr1)
    b.beam(SL, (xc, ridge + 0.06, zr0), (xc, ridge + 0.06, zr1), 0.22, 0.09)
    for sx in (x0 - 0.42, x1 + 0.42):
        b.beam(SL, (sx, eave + 0.02, zr0), (sx, eave + 0.02, zr1), 0.12, 0.14)
    for lz in (-7.6, -4.4, -1.2, 2.0, 5.2, 8.0):
        b.box(LAMP, xc - 0.11, xc + 0.11, 6.9, 6.94, lz - 0.5, lz + 0.5)
        b.box(STEEL, xc - 0.15, xc + 0.15, 6.94, 6.98, lz - 0.56, lz + 0.56)
        for hz in (lz - 0.4, lz + 0.4):
            b.box(STEEL, xc - 0.015, xc + 0.015, 6.98, 7.2, hz - 0.015, hz + 0.015)

    # ---- stairs helper ----
    def stair_flight(z_a, z_b, y_top, y_bot, steps, x_top=13.3, run=0.257, rails=True):
        rise = (y_top - y_bot) / steps
        for i in range(1, steps + 1):
            top = y_top - rise * i
            xa = x_top - run * i
            xb = x_top - run * (i - 1)
            b.box(PLATFORM, xa, xb + 0.02, top - 0.055, top, z_a, z_b)
            b.box(SL, xa, xa + 0.045, top - 0.06, top + 0.012, z_a, z_b)
        p_top = (x_top, y_top - 0.12, 0.0)
        p_bot = (x_top - run * steps, y_bot - 0.12, 0.0)
        for sz in (z_a - 0.05, z_b + 0.05):
            b.beam(STEEL, (p_top[0], p_top[1], sz), (p_bot[0], p_bot[1], sz), 0.1, 0.32)
        b.box(PLATFORM, x_top - run * steps - 0.5, x_top - run * steps, y_bot - 0.08, y_bot, z_a, z_b)
        if rails:
            for sz in (z_a - 0.02, z_b + 0.02):
                b.beam(SL, (x_top, y_top + 0.98, sz), (x_top - run * steps, y_bot + 0.98, sz), 0.055, 0.06)
                b.beam(SL, (x_top, y_top + 0.52, sz), (x_top - run * steps, y_bot + 0.52, sz), 0.04, 0.04)
                n_posts = 5
                for k in range(n_posts + 1):
                    t = k / n_posts
                    px = x_top - run * steps * t
                    py = y_top + (y_bot - y_top) * t
                    b.box(STEEL, px - 0.035, px + 0.035, py, py + 1.0, sz - 0.035, sz + 0.035)
        mid_x = x_top - run * steps * 0.55
        mid_y = (y_top + y_bot) * 0.5 - 0.35
        b.box(STEEL, mid_x - 0.12, mid_x + 0.12, 0.0, mid_y, z_a - 0.05, z_a + 0.07)
        b.box(STEEL, mid_x - 0.12, mid_x + 0.12, 0.0, mid_y, z_b - 0.07, z_b + 0.05)
        b.beam(SL, (mid_x, 0.5, z_a), (mid_x, mid_y, z_b), 0.05, 0.05)

    # island platform stairs (z -1.45..0.45)
    stair_flight(-1.45, 0.45, deck - 0.02, ISLAND_Y, 14)
    for pz in (-1.6, 0.6):
        b.box(STEEL, x0 - 0.11, x0 + 0.11, deck, eave - 0.1, pz - 0.09, pz + 0.09)
    b.beam(STEEL, (x0, eave - 0.14, -1.6), (x0, eave - 0.14, 0.6), 0.1, 0.12)
    # far platform stairs (z -10.45..-8.65)
    stair_flight(-10.45, -8.65, deck - 0.02, FAR_Y, 14)
    for pz in (-10.6, -8.5):
        b.box(STEEL, x0 - 0.11, x0 + 0.11, deck, eave - 0.1, pz - 0.09, pz + 0.09)
    b.beam(STEEL, (x0, eave - 0.14, -10.6), (x0, eave - 0.14, -8.5), 0.1, 0.12)

    # ---- open lattice link gangway (bridge -> station upper floor) ----
    # Two slender legs keep the corridor see-through so low orbits are not walled off.
    def gangway_frame(px, pz, along_x, half_span):
        if along_x:
            for sz in (-half_span, half_span):
                b.box(STEEL, px - 0.07, px + 0.07, deck, 7.05, pz + sz - 0.07, pz + sz + 0.07)
            b.beam(SL, (px, 7.05, pz - half_span), (px, 7.62, pz), 0.09, 0.11)
            b.beam(SL, (px, 7.05, pz + half_span), (px, 7.62, pz), 0.09, 0.11)
            b.beam(SL, (px, 6.62, pz - half_span + 0.2), (px, 6.62, pz + half_span - 0.2), 0.07, 0.07)
        else:
            for sx in (-half_span, half_span):
                b.box(STEEL, px + sx - 0.07, px + sx + 0.07, deck, 7.05, pz - 0.07, pz + 0.07)
            b.beam(SL, (px - half_span, 7.05, pz), (px, 7.62, pz), 0.09, 0.11)
            b.beam(SL, (px + half_span, 7.05, pz), (px, 7.62, pz), 0.09, 0.11)
            b.beam(SL, (px - half_span + 0.2, 6.62, pz), (px + half_span - 0.2, 6.62, pz), 0.07, 0.07)

    def railing_run(p0, p1, bays):
        # p0/p1 are (x, z) end points of a straight railing line at deck level
        x0_, z0_ = p0
        x1_, z1_ = p1
        for i in range(bays + 1):
            t = i / bays
            px = x0_ + (x1_ - x0_) * t
            pz = z0_ + (z1_ - z0_) * t
            b.box(STEEL, px - 0.035, px + 0.035, deck, deck + 1.08, pz - 0.035, pz + 0.035)
        b.beam(SL, (x0_, deck + 1.06, z0_), (x1_, deck + 1.06, z1_), 0.06, 0.065)
        b.beam(SL, (x0_, deck + 0.56, z0_), (x1_, deck + 0.56, z1_), 0.04, 0.04)
        for i in range(bays):
            ta = i / bays
            tb = (i + 1) / bays
            ax, az = x0_ + (x1_ - x0_) * ta, z0_ + (z1_ - z0_) * ta
            bx, bz = x0_ + (x1_ - x0_) * tb, z0_ + (z1_ - z0_) * tb
            b.beam(SL, (ax, deck + 0.12, az), (bx, deck + 0.96, bz), 0.035, 0.035)
            b.beam(SL, (ax, deck + 0.96, az), (bx, deck + 0.12, bz), 0.035, 0.035)

    # leg 1: east-west along z 9.4..10.8 from the bridge to the north-south leg
    ex0, ex1, ez0, ez1 = 8.95, x1, COR_Z0, COR_Z1
    zc = (ez0 + ez1) * 0.5
    b.box(STEEL, ex0, ex1, deck - 0.2, deck, ez0, ez1, skip=("+y",))
    b.box(SL, ex0, ex1, deck, deck + 0.02, ez0 + 0.05, ez1 - 0.05, skip=("-y",))
    railing_run((ex0 + 0.1, ez0 + 0.05), (ex1 - 0.1, ez0 + 0.05), 6)
    railing_run((ex0 + 0.1, ez1 - 0.05), (ex1 - 0.1, ez1 - 0.05), 6)
    for fx in (10.2, 12.4, 14.6):
        gangway_frame(fx, zc, True, 0.68)
    b.prism(ROOF, [(7.62, zc), (7.02, ez1 + 0.22), (7.1, ez1 + 0.22), (7.7, zc)], 0, ex0 - 0.12, ex1 + 0.1)
    b.prism(ROOF, [(7.62, zc), (7.02, ez0 - 0.22), (7.1, ez0 - 0.22), (7.7, zc)], 0, ex0 - 0.12, ex1 + 0.1)
    b.beam(SL, (ex0 - 0.12, 7.68, zc), (ex1 + 0.1, 7.68, zc), 0.16, 0.09)
    for lx in (11.2, 13.4, 15.2):
        b.box(LAMP, lx - 0.36, lx + 0.36, 6.94, 6.98, zc - 0.07, zc + 0.07)
    for sx in (11.8, 14.4):
        b.box(STEEL, sx - 0.09, sx + 0.09, 0.0, deck - 0.2, ez1 - 0.14, ez1 + 0.04)
        b.beam(SL, (sx, deck - 1.05, ez1 - 0.05), (sx, deck - 0.25, ez0 + 0.1), 0.05, 0.055)

    # leg 2: north-south along x 8.9..10.6 up to the station east wall
    nx0, nx1, nz0, nz1 = COR_X0, COR_X1, COR_Z1, 16.8
    xc2 = (nx0 + nx1) * 0.5
    b.box(STEEL, nx0, nx1, deck - 0.2, deck, nz0, nz1, skip=("+y",))
    b.box(SL, nx0 + 0.05, nx1 - 0.05, deck, deck + 0.02, nz0, nz1 - 0.05, skip=("-y",))
    railing_run((nx0 + 0.05, nz0 + 0.1), (nx0 + 0.05, nz1 - 0.1), 4)
    railing_run((nx1 - 0.05, nz0 + 0.1), (nx1 - 0.05, nz1 - 0.1), 4)
    for fz in (11.6, 13.4, 15.2, 16.6):
        gangway_frame(xc2, fz, False, 0.62)
    b.prism(ROOF, [(xc2, 7.62), (nx1 + 0.24, 7.02), (nx1 + 0.24, 7.1), (xc2, 7.7)], 2, nz0 - 0.18, nz1 + 0.08)
    b.prism(ROOF, [(xc2, 7.62), (nx0 - 0.24, 7.02), (nx0 - 0.24, 7.1), (xc2, 7.7)], 2, nz0 - 0.18, nz1 + 0.08)
    b.beam(SL, (xc2, 7.68, nz0 - 0.18), (xc2, 7.68, nz1 + 0.08), 0.16, 0.09)
    for lz in (12.4, 14.3, 16.0):
        b.box(LAMP, xc2 - 0.07, xc2 + 0.07, 6.94, 6.98, lz - 0.36, lz + 0.36)
    for cz in (12.3, 14.4):
        b.box(STEEL, nx1 - 0.04, nx1 + 0.12, 0.0, deck - 0.2, cz - 0.09, cz + 0.09)
        b.beam(SL, (nx1 + 0.04, deck - 1.05, cz), (nx0 + 0.1, deck - 0.25, cz), 0.05, 0.055)
    # lit doorway from the gangway into the station upper floor
    b.box(WIN_WARM, BLD_X1 - 0.04, BLD_X1 + 0.03, 5.3, 6.72, 15.55, 16.65)
    b.box(MDARK, BLD_X1 - 0.05, BLD_X1 + 0.06, 5.2, 6.84, 15.42, 15.55)
    b.box(MDARK, BLD_X1 - 0.05, BLD_X1 + 0.06, 5.2, 6.84, 16.65, 16.78)
    b.box(MDARK, BLD_X1 - 0.05, BLD_X1 + 0.06, 6.72, 6.86, 15.42, 16.78)

def build_far_platform(b, rng):
    x0, x1, z0, z1 = FAR_X0, FAR_X1, FAR_Z0, FAR_Z1
    b.box(PLATFORM, x0, x1, 0.0, FAR_Y - 0.05, z0, z1, skip=("-y",))
    b.box(PLATFORM, x0 - 0.1, x1 + 0.1, FAR_Y - 0.05, FAR_Y, z0, z1)
    # track-side coping + amber tactile strip (track A is on the +z side)
    b.box(SL, x0 - 0.1, x1 + 0.1, FAR_Y - 0.07, FAR_Y + 0.005, z1 - 0.3, z1 + 0.02)
    b.box(EDGE, x0 + 0.2, x1 - 0.2, FAR_Y - 0.002, FAR_Y + 0.022, z1 - 0.62, z1 - 0.4)
    # back fence along the far edge, broken at the stair landing (x 9.5..12.6)
    fence_xs = [x0 + 0.2 + i * 2.35 for i in range(9)] + [12.75, 13.2]
    fence_xs = [x for x in fence_xs if x < 12.6 or x > 12.75]
    for i, fx in enumerate(fence_xs):
        b.box(STEEL, fx - 0.045, fx + 0.045, FAR_Y, FAR_Y + 1.0, z0 + 0.06, z0 + 0.15)
    runs = [(x0 + 0.2, 9.35), (12.85, x1 - 0.15)]
    for (ra, rb) in runs:
        b.beam(SL, (ra, FAR_Y + 0.95, z0 + 0.1), (rb, FAR_Y + 0.95, z0 + 0.1), 0.06, 0.06)
        b.beam(SL, (ra, FAR_Y + 0.5, z0 + 0.1), (rb, FAR_Y + 0.5, z0 + 0.1), 0.045, 0.045)

    # small shelter x -7..-1.6
    sx0, sx1, sz0, sz1 = -7.0, -1.6, z0 + 0.35, z1 - 0.9
    for cx in (sx0 + 0.12, sx1 - 0.12):
        for cz in (sz0 + 0.12, sz1 - 0.12):
            b.box(STEEL, cx - 0.075, cx + 0.075, FAR_Y, 3.5, cz - 0.075, cz + 0.075)
    b.box(MDARK, sx0, sx1, 3.5, 3.72, sz0 - 0.25, sz1 + 0.3)
    b.box(ROOF, sx0 - 0.35, sx1 + 0.35, 3.72, 3.9, sz0 - 0.55, sz1 + 0.6)
    b.box(MDARK, sx0, sx1, FAR_Y, 3.5, sz0, sz0 + 0.16)
    for wx in (sx0 + 1.2, sx0 + 3.1, sx0 + 4.4):
        b.box(pick_glass(rng, 0.55, 0.25), wx - 0.72, wx + 0.72, 2.0, 2.95, sz0 + 0.16, sz0 + 0.2)
    b.box(LAMP, sx0 + 1.0, sx1 - 1.0, 3.44, 3.5, (sz0 + sz1) * 0.5 - 0.07, (sz0 + sz1) * 0.5 + 0.07)
    bench(b, (sx0 + sx1) * 0.5, sz0 + 0.75, length=1.8, base_y=FAR_Y, facing=1.0)

    # lamp posts (shorter, simpler)
    for lx in (-14.5, -10.5, 1.0, 5.2, 8.2):
        lamp_post(b, lx, z0 + 0.55, FAR_Y, 2.55, arm_dz=0.3)

    # parcels / crates
    for (cx, cz, sx, sy, sz, mat) in ((2.6, z1 - 0.7, 0.6, 0.45, 0.45, WOOD), (3.2, z1 - 0.75, 0.45, 0.35, 0.4, SL)):
        b.box(mat, cx - sx / 2, cx + sx / 2, FAR_Y, FAR_Y + sy, cz - sz / 2, cz + sz / 2)

    # small non-dynamic far platform name totem (silhouette filler)
    b.box(STEEL, -16.4, -16.26, FAR_Y, 3.2, z0 + 1.05, z0 + 1.19)
    b.box(STEEL, -15.1, -14.96, FAR_Y, 3.2, z0 + 1.05, z0 + 1.19)
    b.box(SL, -16.55, -14.8, 2.55, 3.2, z0 + 1.02, z0 + 1.22)
    b.box(WIN_DIM, -16.45, -14.9, 2.68, 3.08, z0 + 1.22, z0 + 1.24)


# ------------------------------------------------------------------ catenary


def build_catenary(b):
    # Portals sit either inside the min-zoom ball (r <= 18.5) or well beyond
    # the max zoom radius (35), so the camera can never clip a mast.
    portal_x = [-45.0, -37.0, -14.0, -4.8, 4.0, 12.4, 37.0, 45.0]
    mast_z = 11.35
    for px in portal_x:
        for sgn in (-1.0, 1.0):
            mz = sgn * mast_z
            b.box(SL, px - 0.34, px + 0.34, 0.0, 0.38, mz - 0.34, mz + 0.34, skip=("-y",))
            b.box(STEEL, px - 0.14, px + 0.14, 0.38, 8.95, mz - 0.14, mz + 0.14)
            b.box(SL, px - 0.19, px + 0.19, 8.95, 9.1, mz - 0.19, mz + 0.19)
        b.beam(STEEL, (px, 8.06, -mast_z), (px, 8.06, mast_z), 0.13, 0.18)
        b.beam(STEEL, (px, 8.78, -mast_z), (px, 8.78, mast_z), 0.12, 0.14)
        verts_z = [-mast_z, -7.1, -2.8, 2.8, 7.1, mast_z]
        for vz in verts_z:
            b.beam(SL, (px, 8.06, vz), (px, 8.78, vz), 0.07, 0.07)
        for i in range(len(verts_z) - 1):
            za, zb = verts_z[i], verts_z[i + 1]
            if i % 2 == 0:
                b.beam(SL, (px, 8.1, za), (px, 8.74, zb), 0.055, 0.055)
            else:
                b.beam(SL, (px, 8.74, za), (px, 8.1, zb), 0.055, 0.055)
        for tz in TRACKS:
            b.beam(STEEL, (px, 8.06, tz), (px, 7.24, tz), 0.055, 0.07)
            b.beam(SL, (px, 7.24, tz), (px, 6.9, tz), 0.05, 0.06)
            b.beam(SL, (px, 6.9, tz), (px, 5.66, tz), 0.045, 0.055)
            b.box(SL, px - 0.1, px + 0.1, 6.78, 6.94, tz - 0.1, tz + 0.1)
            b.box(STEEL, px - 0.06, px + 0.06, 5.58, 5.68, tz - 0.06, tz + 0.06)
        b.box(LAMP, px - 0.22, px + 0.22, 2.3, 2.44, -mast_z - 0.19, -mast_z - 0.15)
    for tz in TRACKS:
        b.beam(RAIL, (-48.0, 5.62, tz), (48.0, 5.62, tz), 0.035, 0.035, caps=False)
        b.beam(STEEL, (-48.0, 6.86, tz), (48.0, 6.86, tz), 0.035, 0.035, caps=False)
        for i in range(len(portal_x) - 1):
            xa, xb = portal_x[i], portal_x[i + 1]
            span = xb - xa
            nd = max(2, int(round(span / 4.5)))
            for k in range(1, nd):
                dx = xa + span * k / nd
                b.beam(SL, (dx, 5.64, tz), (dx, 6.84, tz), 0.028, 0.028, caps=False)

def small_signal(b, x, z, height, facing, lenses=1):
    """Lineside signal with a small hooded head; facing = -1 looks toward -x."""
    s = 0.05
    b.box(SL, x - 0.26, x + 0.26, 0.0, 0.3, z - 0.26, z + 0.26, skip=("-y",))
    b.box(STEEL, x - 0.085, x + 0.085, 0.3, height, z - 0.085, z + 0.085)
    head_h = 0.55 + 0.5 * lenses
    hy = height - head_h * 0.5
    b.box(T_UNDER, x - 0.26, x + 0.26, height - head_h, height, z - 0.24, z + 0.24)
    b.box(STEEL, x - 0.3, x + 0.3, height, height + 0.09, z - 0.3, z + 0.3)
    for i in range(lenses):
        ly = height - 0.36 - i * 0.5
        lx = x + facing * 0.27
        mat = SIG_GREEN if i == lenses - 1 else WIN_DIM
        b.box(mat, lx - 0.02, lx + 0.02, ly - 0.11, ly + 0.11, z - 0.1, z + 0.1)
        # hood
        b.box(T_UNDER, lx - 0.14 if facing < 0 else lx - 0.02, lx + 0.02 if facing < 0 else lx + 0.14,
              ly + 0.13, ly + 0.18, z - 0.15, z + 0.15)


def build_signals(b):
    # hero signal static hardware matching the three.js lenses at (7.0, 5.86/5.2/4.54, 2.882)
    sx, sz = SIGNAL_X, SIGNAL_Z
    b.box(MDARK, sx - 0.35, sx + 0.35, 0.0, 0.25, sz - 0.35, sz + 0.35, skip=("-y",))
    b.box(STEEL, sx - 0.14, sx + 0.14, 0.25, 6.2, sz - 0.14, sz + 0.14)
    b.box(SL, sx - 0.18, sx + 0.18, 6.2, 6.34, sz - 0.18, sz + 0.18)
    b.box(STEEL, sx - 1.1, sx + 0.1, 6.2, 6.34, sz - 0.08, sz + 0.08)
    # head housing (front face at z = sz + 0.21 = 2.86)
    b.box(T_UNDER, sx - 0.43, sx + 0.43, 4.2, 6.2, sz - 0.21, sz + 0.21)
    b.box(SL, sx - 0.47, sx + 0.47, 6.06, 6.2, sz - 0.24, sz + 0.24)
    for ly in (5.86, 5.2, 4.54):
        # visor hood above each lens
        b.box(T_UNDER, sx - 0.3, sx + 0.3, ly + 0.245, ly + 0.305, sz + 0.2, sz + 0.42)
        b.box(T_UNDER, sx - 0.3, sx - 0.26, ly - 0.12, ly + 0.27, sz + 0.2, sz + 0.4)
        b.box(T_UNDER, sx + 0.26, sx + 0.3, ly - 0.12, ly + 0.27, sz + 0.2, sz + 0.4)
        # dark bezel ring behind the additive lens
        b.box(T_UNDER, sx - 0.26, sx + 0.26, ly - 0.26, ly - 0.2, sz + 0.2, sz + 0.235)
        b.box(T_UNDER, sx - 0.26, sx + 0.26, ly + 0.2, ly + 0.26, sz + 0.2, sz + 0.235)
    # ladder up the back of the post
    for lz in (sz - 0.25, sz - 0.05):
        b.box(SL, sx - 0.16, sx - 0.14, 0.8, 5.8, lz - 0.015, lz + 0.015)
    y = 0.95
    while y < 5.7:
        b.box(SL, sx - 0.16, sx - 0.13, y, y + 0.035, sz - 0.25, sz - 0.05)
        y += 0.34

    # distant home signals
    small_signal(b, -34.0, -3.0, 5.4, facing=1, lenses=2)
    small_signal(b, 37.0, 3.0, 5.6, facing=1, lenses=2)
    small_signal(b, -39.0, 12.6, 5.2, facing=1, lenses=1)
    # cantilever bracket over track B (x = 27)
    bx, bz = 27.0, 6.55
    b.box(SL, bx - 0.3, bx + 0.3, 0.0, 0.35, bz - 0.3, bz + 0.3, skip=("-y",))
    b.box(STEEL, bx - 0.12, bx + 0.12, 0.35, 7.1, bz - 0.12, bz + 0.12)
    b.beam(STEEL, (bx, 6.7, bz), (bx, 6.7, 3.3), 0.11, 0.16)
    b.beam(SL, (bx, 7.05, bz), (bx, 6.78, 4.2), 0.06, 0.07)
    for hz in (4.05, 3.6):
        b.box(STEEL, bx - 0.03, bx + 0.03, 6.7, 6.05, hz - 0.03, hz + 0.03)
        b.box(T_UNDER, bx - 0.24, bx + 0.24, 5.0, 5.9, hz - 0.24, hz + 0.24)
        b.box(SIG_GREEN, bx + 0.24, bx + 0.27, 5.08, 5.3, hz - 0.1, hz + 0.1)
        b.box(WIN_DIM, bx + 0.24, bx + 0.27, 5.5, 5.72, hz - 0.1, hz + 0.1)
        b.box(T_UNDER, bx + 0.24, bx + 0.42, 5.33, 5.38, hz - 0.13, hz + 0.13)


# ------------------------------------------------------------------ goods shed, water tower, yard clutter


def build_goods_shed(b, rng):
    x0, x1, z0, z1 = -26.0, -17.0, 12.0, 17.2
    wall_h = 3.25
    b.box(MASONRY, x0, x1, 0.0, wall_h, z0, z1, skip=("-y", "+y"))
    b.box(MDARK, x0 - 0.1, x1 + 0.1, 0.0, 0.55, z0 - 0.1, z1 + 0.1, skip=("-y",))
    b.box(PLATFORM, x0 - 0.4, x1 + 0.4, 0.0, 0.85, z0 - 0.85, z0 + 0.05, skip=("-y",))
    b.box(SL, x0 - 0.45, x1 + 0.45, 0.82, 0.88, z0 - 0.92, z0 - 0.78)
    rz = (z0 + z1) * 0.5
    ey, ry = wall_h, 4.78
    ex0, ex1, ez0, ez1 = x0 - 0.35, x1 + 0.35, z0 - 0.35, z1 + 0.35
    b.poly(ROOF, [(ex0, ey, ez0), (ex1, ey, ez0), (ex1, ry, rz), (ex0, ry, rz)], hint=(0, 0.75, -0.66))
    b.poly(ROOF, [(ex1, ey, ez1), (ex0, ey, ez1), (ex0, ry, rz), (ex1, ry, rz)], hint=(0, 0.75, 0.66))
    b.poly(MDARK, [(ex0, ey, ez1), (ex0, ey, ez0), (ex0, ry, rz)], hint=(-1, 0.2, 0))
    b.poly(MDARK, [(ex1, ey, ez0), (ex1, ey, ez1), (ex1, ry, rz)], hint=(1, 0.2, 0))
    b.beam(SL, (ex0, ry + 0.02, rz), (ex1, ry + 0.02, rz), 0.16, 0.12)
    b.box(T_UNDER, -22.9, -19.1, 0.85, 3.0, z0 - 0.08, z0)
    b.box(SL, -22.98, -19.02, 3.0, 3.14, z0 - 0.12, z0)
    for dx in (-22.2, -21.0, -19.8):
        b.box(WIN_DIM, dx - 0.4, dx + 0.4, 2.1, 2.72, z0 - 0.11, z0 - 0.06)
    for wx in (-24.4, -21.5, -18.6):
        b.box(pick_glass(rng, 0.42, 0.3), wx - 0.5, wx + 0.5, 1.25, 2.35, z0 - 0.04, z0)
        b.box(pick_glass(rng, 0.4, 0.3), wx - 0.45, wx + 0.45, 1.3, 2.3, z1, z1 + 0.04)
    for wx in (-23.6, -19.4):
        b.box(pick_glass(rng, 0.4, 0.3), x0 - 0.04, x0, 1.25, 2.25, wx - 0.5, wx + 0.5)
        b.box(pick_glass(rng, 0.4, 0.3), x1, x1 + 0.04, 1.25, 2.25, wx - 0.5, wx + 0.5)
    b.box(LAMP, -21.6, -20.4, 3.44, 3.5, z0 - 0.5, z0 - 0.38)
    lamp_post(b, -17.6, 11.2, 0.0, 2.9, arm_dz=-0.3)
    for (cx, cy, sx, sy, sz, mat) in ((-25.2, 0.85, 0.7, 0.55, 0.55, WOOD), (-24.4, 0.85, 0.5, 0.42, 0.5, SL),
                                      (-18.0, 0.85, 0.65, 0.5, 0.55, WOOD), (-18.7, 0.85, 0.45, 0.38, 0.45, AWNING)):
        b.box(mat, cx - sx / 2, cx + sx / 2, cy, cy + sy, z0 - 0.7 - sz / 2, z0 - 0.7 + sz / 2)
    for lz in (z0 + 1.0, z0 + 1.45):
        b.box(SL, x1 + 0.05, x1 + 0.09, 0.0, wall_h, lz - 0.02, lz + 0.02)
    y = 0.4
    while y < wall_h - 0.1:
        b.box(SL, x1 + 0.05, x1 + 0.09, y, y + 0.04, z0 + 1.0, z0 + 1.45)
        y += 0.4

def build_water_tower(b):
    cx, cz = -11.8, 12.3
    # legs + cross bracing
    offs = 1.15
    for sx in (-offs, offs):
        for sz in (-offs, offs):
            b.box(SL, cx + sx - 0.29, cx + sx + 0.29, 0.0, 0.32, cz + sz - 0.29, cz + sz + 0.29, skip=("-y",))
            b.box(STEEL, cx + sx - 0.13, cx + sx + 0.13, 0.32, 6.7, cz + sz - 0.13, cz + sz + 0.13)
    for lvl in (1.6, 3.6, 5.6):
        for sgn in (-1.0, 1.0):
            b.beam(SL, (cx - offs, lvl, cz + sgn * offs), (cx + offs, lvl, cz + sgn * offs), 0.08, 0.1)
            b.beam(SL, (cx + sgn * offs, lvl, cz - offs), (cx + sgn * offs, lvl, cz + offs), 0.08, 0.1)
    for sgn in (-1.0, 1.0):
        b.beam(STEEL, (cx - offs, 0.5, cz + sgn * offs), (cx + offs, 5.5, cz + sgn * offs), 0.055, 0.06)
        b.beam(STEEL, (cx - offs, 5.5, cz + sgn * offs), (cx + offs, 0.5, cz + sgn * offs), 0.055, 0.06)
        b.beam(STEEL, (cx + sgn * offs, 0.5, cz - offs), (cx + sgn * offs, 5.5, cz + offs), 0.055, 0.06)
        b.beam(STEEL, (cx + sgn * offs, 5.5, cz - offs), (cx + sgn * offs, 0.5, cz + offs), 0.055, 0.06)
    # platform ring at the top of the legs
    b.box(SL, cx - 1.55, cx + 1.55, 6.55, 6.72, cz - 1.55, cz + 1.55)
    b.box(STEEL, cx - 1.3, cx + 1.3, 6.72, 6.85, cz - 1.3, cz + 1.3)
    # tank + bands + conical roof
    b.cyl(SL, (cx, 6.85, cz), (cx, 9.55, cz), 1.55, 1.55, seg=14)
    for by in (7.25, 8.7, 9.45):
        b.cyl(STEEL, (cx, by, cz), (cx, by + 0.12, cz), 1.6, 1.6, seg=14)
    b.cyl(ROOF, (cx, 9.55, cz), (cx, 10.35, cz), 1.72, 0.12, seg=14)
    b.cyl(SL, (cx, 10.35, cz), (cx, 10.75, cz), 0.06, 0.03, seg=5)
    # outlet pipe and ladder
    b.cyl(STEEL, (cx, 1.2, cz + 1.55), (cx, 1.2, cz + 2.6), 0.13, 0.13, seg=7)
    b.cyl(STEEL, (cx, 1.2, cz + 2.6), (cx, 0.0, cz + 2.6), 0.13, 0.13, seg=7)
    for lx in (cx - 0.22, cx + 0.22):
        b.box(SL, lx - 0.025, lx + 0.025, 0.2, 9.4, cz - 1.68, cz - 1.62)
    y = 0.5
    while y < 9.3:
        b.box(SL, cx - 0.22, cx + 0.22, y, y + 0.035, cz - 1.68, cz - 1.62)
        y += 0.36
    # warning lamp on the roof
    b.box(LAMP, cx - 0.12, cx + 0.12, 9.7, 9.9, cz + 1.55, cz + 1.75)


def build_yard_extras(b, rng):
    # small signal cabin / store behind the footbridge (low, radius ~24-26)
    x0, x1, z0, z1 = 19.0, 23.5, 12.4, 15.6
    b.box(MASONRY, x0, x1, 0.0, 3.0, z0, z1, skip=("-y", "+y"))
    b.box(ROOF, x0 - 0.3, x1 + 0.3, 3.0, 3.22, z0 - 0.3, z1 + 0.3)
    b.box(WIN_WARM, 20.0, 22.3, 1.55, 2.35, z0 - 0.04, z0)
    b.box(SL, 19.9, 22.4, 1.44, 1.55, z0 - 0.1, z0)
    b.box(WIN_DIM, x1, x1 + 0.04, 1.5, 2.3, 13.3, 14.7)
    b.box(STEEL, 22.6, 23.1, 0.0, 2.2, z0 - 0.05, z0)
    # low warehouses well outside the 35 m max zoom radius
    for (ax0, ax1, az0, az1, h, ridge, mat_glass) in (
        (-41.0, -33.0, 20.0, 26.0, 4.0, 5.8, WIN_DIM),
        (32.0, 40.0, 22.0, 28.5, 4.6, 6.6, WIN_DIM),
        (-37.0, -29.5, -26.0, -21.0, 3.6, 5.0, WIN_DIM),
        (29.5, 37.5, -27.0, -21.5, 3.8, 5.2, WIN_DIM),
    ):
        b.box(MDARK, ax0, ax1, 0.0, h, az0, az1, skip=("-y", "+y"))
        azc = (az0 + az1) * 0.5
        ey, ry = h, ridge
        b.poly(ROOF, [(ax0 - 0.3, ey, az0 - 0.3), (ax1 + 0.3, ey, az0 - 0.3), (ax1 + 0.3, ry, azc), (ax0 - 0.3, ry, azc)], hint=(0, 0.8, -0.6))
        b.poly(ROOF, [(ax1 + 0.3, ey, az1 + 0.3), (ax0 - 0.3, ey, az1 + 0.3), (ax0 - 0.3, ry, azc), (ax1 + 0.3, ry, azc)], hint=(0, 0.8, 0.6))
        b.poly(MDARK, [(ax0 - 0.3, ey, az1 + 0.3), (ax0 - 0.3, ey, az0 - 0.3), (ax0 - 0.3, ry, azc)], hint=(-1, 0.2, 0))
        b.poly(MDARK, [(ax1 + 0.3, ey, az0 - 0.3), (ax1 + 0.3, ey, az1 + 0.3), (ax1 + 0.3, ry, azc)], hint=(1, 0.2, 0))
        nwin = 4
        for i in range(nwin):
            wx = ax0 + 1.2 + i * (ax1 - ax0 - 2.4) / (nwin - 1)
            b.box(mat_glass, wx - 0.55, wx + 0.55, 1.5, 2.4, az0 - 0.04, az0)
        b.box(T_UNDER, (ax0 + ax1) * 0.5 - 1.1, (ax0 + ax1) * 0.5 + 1.1, 0.0, 2.7, az0 - 0.06, az0)

def build_parked_rake(b, rng):
    """Parked rake on the S1 siding (x -36.5..-22.9, z = TRACK_S1_Z)."""
    z = TRACK_S1_Z
    body_prof = [(0.80, -1.34), (0.80, 1.34), (2.10, 1.34), (2.10, -1.34)]
    roof_prof = [(2.10, -1.34), (2.10, 1.34), (2.28, 1.16), (2.42, 0.7), (2.48, 0.0), (2.42, -0.7), (2.28, -1.16)]
    spans = [(-36.5, -32.4), (-32.0, -27.9), (-27.5, -23.4)]
    for (xa, xb) in spans:
        b.prism(RAKE_BODY, body_prof, 0, xb, xa)
        b.prism(ROOF, roof_prof, 0, xb, xa)
        b.box(STEEL, xa + 0.1, xb - 0.1, 0.58, 0.84, z - 1.05, z + 1.05)
        for cx in (xa + 1.05, xb - 1.05):
            b.box(STEEL, cx - 0.8, cx + 0.8, 0.4, 0.7, z - 0.95, z + 0.95)
            for wx in (cx - 0.5, cx + 0.5):
                for wz in (z - 0.86, z + 0.86):
                    b.cyl(SL, (wx, 0.36, wz - 0.06), (wx, 0.36, wz + 0.06), 0.36, 0.36, seg=8)
        b.box(AWNING, xa + 0.15, xb - 0.15, 0.92, 1.04, z + 1.33, z + 1.385)
        b.box(AWNING, xa + 0.15, xb - 0.15, 0.92, 1.04, z - 1.385, z - 1.33)
        for i in range(4):
            wx = xa + 0.82 + i * 0.69
            for sgn in (1.0, -1.0):
                glass = pick_glass(rng, 0.25, 0.35) if (i + int(abs(xa))) % 3 else WIN_DARK
                b.box(glass, wx - 0.27, wx + 0.27, 1.34, 1.8, z + sgn * 1.34 - (0.04 if sgn < 0 else 0.0), z + sgn * 1.34 + (0.04 if sgn > 0 else 0.0))
        b.box(ROOF, xa + 0.9, xa + 1.8, 2.4, 2.57, z - 0.5, z + 0.5)
        b.box(ROOF, xb - 1.8, xb - 0.9, 2.4, 2.57, z - 0.5, z + 0.5)
        b.box(T_UNDER, xb + 0.0, xb + 0.45, 1.05, 2.0, z - 0.82, z + 0.82)
    # loco-ish nose at the right end
    b.prism(RAKE_BODY, [(-23.4, 0.8), (-22.85, 0.8), (-22.85, 1.1), (-22.9, 1.6), (-23.1, 2.05), (-23.4, 2.1)], 2, z - 1.3, z + 1.3)
    b.box(T_UNDER, -23.0, -22.9, 0.98, 1.2, z - 0.86, z - 0.74)
    b.box(T_UNDER, -23.0, -22.9, 0.98, 1.2, z + 0.74, z + 0.86)


# ------------------------------------------------------------------ trees + skyline


def in_exclusion(x, z):
    r = math.hypot(x - 0.4, z - 0.2)
    if r < 37.2 or r > 44.2:
        return True
    # warehouses (outside the zoom ring)
    if -43.0 <= x <= -32.4 and 19.4 <= z <= 26.6:
        return True
    if 31.4 <= x <= 40.6 and 21.4 <= z <= 29.1:
        return True
    if -37.6 <= x <= -28.9 and -26.6 <= z <= -20.4:
        return True
    if 28.9 <= x <= 38.1 and -27.6 <= z <= -20.9:
        return True
    # forecourt path + boundary wall
    if -2.9 <= x <= 2.9 and z >= 26.0:
        return True
    if abs(x) > 44.0 or abs(z) > 44.0:
        return True
    return False

def tree(b, x, z, rng):
    h = rng.uniform(5.2, 7.8)
    tr = rng.uniform(0.13, 0.2)
    b.cyl(WOOD, (x, 0.0, z), (x, h * 0.36, z), tr, tr * 0.75, seg=5, caps=False)
    mat = TREE if rng.random() < 0.55 else TREE_LT
    r = h * rng.uniform(0.2, 0.27)
    if rng.random() < 0.5:
        b.ico(mat, x, h * 0.66, z, r, h * 0.29, r, rot=rng.uniform(0, 3.1))
        b.cyl(mat, (x, h * 0.76, z), (x, h * 1.02, z), r * 0.62, 0.0, seg=6)
    else:
        b.cyl(mat, (x, h * 0.3, z), (x, h * 0.7, z), r * 0.86, r * 0.48, seg=6, caps=False)
        b.cyl(mat, (x, h * 0.54, z), (x, h * 0.94, z), r * 0.7, r * 0.3, seg=6, caps=False)
        b.cyl(mat, (x, h * 0.78, z), (x, h * 1.03, z), r * 0.42, 0.0, seg=6)


def build_trees(b, rng):
    placed = []
    regions = [
        # x range, z range, count - a belt just outside the camera's outermost zoom orbit
        (-44.0, 44.0, -44.0, -37.6, 22),
        (-44.0, 44.0, 37.6, 44.0, 14),
        (37.6, 44.0, -36.0, 36.0, 12),
        (-44.0, -37.6, -36.0, 36.0, 12),
    ]
    for (rx0, rx1, rz0, rz1, count) in regions:
        tries = 0
        done = 0
        while done < count and tries < count * 40:
            tries += 1
            x = rng.uniform(rx0, rx1)
            z = rng.uniform(rz0, rz1)
            if in_exclusion(x, z):
                continue
            if any((x - px) ** 2 + (z - pz) ** 2 < 6.5 for (px, pz) in placed):
                continue
            placed.append((x, z))
            tree(b, x, z, rng)
            done += 1

def build_skyline(b, rng):
    count = 84
    for i in range(count):
        angle = (i + rng.uniform(-0.3, 0.3)) * 2.0 * math.pi / count
        radius = rng.uniform(47.0, 61.0)
        tall = (i % 9 == 4)
        cx = math.cos(angle) * radius
        cz = math.sin(angle) * radius
        w = rng.uniform(4.6, 9.2)
        d = rng.uniform(4.2, 8.0)
        h = rng.uniform(24.0, 33.0) if tall else rng.uniform(5.5, 16.0)
        if i % 13 == 7:
            h = rng.uniform(17.0, 21.0)
        b.box(SKYLINE, cx - w / 2, cx + w / 2, 0.0, h, cz - d / 2, cz + d / 2, skip=("-y",))
        # rooftop details
        if not tall and rng.random() < 0.35:
            b.box(SKYLINE, cx - w * 0.2, cx + w * 0.2, h, h + rng.uniform(1.0, 2.2), cz - d * 0.2, cz + d * 0.2)
        if tall:
            b.cyl(SKYLINE, (cx, h, cz), (cx, h + 5.0, cz), 0.25, 0.08, seg=5)
            b.box(T_TAIL, cx - 0.22, cx + 0.22, h + 5.0, h + 5.35, cz - 0.22, cz + 0.22)
        # sparse lit windows on the inward-facing side
        sx = -1.0 if cx > 0 else 1.0
        sz = -1.0 if cz > 0 else 1.0
        if abs(cx) > abs(cz):
            fx = cx + sx * (w / 2 + 0.04)
            cols = max(1, int(d / 2.0))
            rows = max(1, int((h - 2.5) / 2.4))
            for _ in range(rng.randint(2, 5)):
                cc = rng.randrange(cols)
                rr = rng.randrange(rows)
                wy = 1.8 + rr * 2.4
                wz = cz - d / 2 + 1.0 + cc * 2.0
                if wy + 0.75 > h - 0.4:
                    continue
                pts = [(fx, wy, wz - 0.27), (fx, wy, wz + 0.27), (fx, wy + 0.72, wz + 0.27), (fx, wy + 0.72, wz - 0.27)]
                b.poly(SKY_WIN, pts, hint=(-sx, 0, 0))
        else:
            fz = cz + sz * (d / 2 + 0.04)
            cols = max(1, int(w / 2.0))
            rows = max(1, int((h - 2.5) / 2.4))
            for _ in range(rng.randint(2, 5)):
                cc = rng.randrange(cols)
                rr = rng.randrange(rows)
                wy = 1.8 + rr * 2.4
                wx = cx - w / 2 + 1.0 + cc * 2.0
                if wy + 0.75 > h - 0.4:
                    continue
                pts = [(wx - 0.27, wy, fz), (wx + 0.27, wy, fz), (wx + 0.27, wy + 0.72, fz), (wx - 0.27, wy + 0.72, fz)]
                b.poly(SKY_WIN, pts, hint=(0, 0, -sz))


# ------------------------------------------------------------------ trains


def side_decal_box(b, mat, x0, x1, y0, y1, side, proud=0.05):
    """Thin panel sitting on the outside of a coach side (z = +-1.345)."""
    if side > 0:
        b.box(mat, x0, x1, y0, y1, 1.30, 1.345 + proud)
    else:
        b.box(mat, x0, x1, y0, y1, -1.345 - proud, -1.30)


def train_side_quad(b, mat, x0, x1, y0, y1, side, z_out):
    # viewer on +z sees +x to their right; viewer on -z sees +x to their left
    if side > 0:
        corners = [(x0, y0, z_out), (x1, y0, z_out), (x1, y1, z_out), (x0, y1, z_out)]
    else:
        corners = [(x1, y0, z_out), (x0, y0, z_out), (x0, y1, z_out), (x1, y1, z_out)]
    b.quad_uv(mat, corners, [(0.0, 0.0), (1.0, 0.0), (1.0, 1.0), (0.0, 1.0)])


def bogie(b, cx, under_mat, wheel_mat):
    b.box(under_mat, cx - 0.85, cx + 0.85, 0.42, 0.72, -0.98, 0.98)
    b.box(under_mat, cx - 0.95, cx + 0.95, 0.32, 0.5, -1.06, -0.94)
    b.box(under_mat, cx - 0.95, cx + 0.95, 0.32, 0.5, 0.94, 1.06)
    for wx in (cx - 0.52, cx + 0.52):
        for wz in (-0.86, 0.86):
            b.cyl(wheel_mat, (wx, 0.36, wz - 0.06), (wx, 0.36, wz + 0.06), 0.36, 0.36, seg=10)
            b.cyl(under_mat, (wx, 0.36, wz - 0.09), (wx, 0.36, wz + 0.09), 0.14, 0.14, seg=6)


def build_train(b, letter, body_mat, glow_mat, sign_mat, seed, with_tail, rng_states):
    body_prof = [(0.80, -1.34), (0.80, 1.34), (2.14, 1.36), (2.14, -1.36)]
    roof_prof = [(2.14, -1.36), (2.14, 1.36), (2.30, 1.18), (2.44, 0.72), (2.50, 0.0), (2.44, -0.72), (2.30, -1.18)]
    under = T_UNDER
    wheel = SL

    def tglass(rng, warm=0.74, dim=0.16):
        r = rng.random()
        if r < warm:
            return glow_mat
        if r < warm + dim:
            return WIN_DIM
        return T_UNDER

    # ---------------- locomotive (nose x = 0 .. -4.30) ----------------
    lx0, lx1 = -4.30, -0.50
    b.prism(body_mat, body_prof, 0, lx0, lx1)
    b.prism(ROOF, roof_prof, 0, lx0, lx1)
    # nose wedge
    nose_prof = [(lx1, 0.80), (0.0, 0.80), (0.0, 1.12), (0.035, 1.62), (-0.28, 2.04), (lx1, 2.14)]
    b.prism(body_mat, nose_prof, 2, -1.34, 1.34)
    # nose roof brow
    b.prism(ROOF, [(lx1 + 0.02, 2.14), (lx1, 2.16), (-0.26, 2.08), (-0.28, 2.04)], 2, -1.30, 1.30)
    # underframe + front buffer beam + coupler
    b.box(under, -4.26, -0.18, 0.58, 0.84, -1.06, 1.06)
    b.box(under, -0.06, 0.03, 0.60, 0.86, -1.22, 1.22)
    b.box(under, 0.0, 0.14, 0.66, 0.80, -0.09, 0.09)
    bogie(b, -1.05, under, wheel)
    bogie(b, -3.35, under, wheel)
    # cab windscreen panes on the raked nose
    for (za, zb) in ((-1.14, -0.1), (0.1, 1.14)):
        pts = [(0.085, 1.665, za), (-0.225, 2.025, za), (-0.225, 2.025, zb), (0.085, 1.665, zb)]
        b.poly(under, pts, hint=(0.75, 0.66, 0.0))
        # centre pillar
    b.beam(SL, (0.095, 1.66, 0.0), (-0.235, 2.03, 0.0), 0.075, 0.07)
    # headlamps + marker lamp in emissive material
    for hz in (-0.86, 0.86):
        b.cyl(T_HEAD, (-0.01, 1.36, hz), (0.075, 1.36, hz), 0.125, 0.125, seg=8)
    b.box(T_HEAD, 0.02, 0.07, 1.16, 1.28, -0.14, 0.14)
    # livery stripe + cab side windows + doors
    for side in (1.0, -1.0):
        side_decal_box(b, T_STRIPE, -4.28, -0.06, 0.92, 1.05, side, 0.045)
        # front stripe wrap
        # cab door window near the rear
        side_decal_box(b, under, -4.24, -3.86, 1.12, 1.78, side, 0.035)
        glass = tglass(rng_states, 0.55, 0.25)
        side_decal_box(b, glass, -4.14, -3.94, 1.34, 1.66, side, 0.055)
        # four cab/side windows
        for wx in (-3.45, -2.72, -1.99, -1.26):
            g = tglass(rng_states, 0.78, 0.14)
            side_decal_box(b, g, wx - 0.27, wx + 0.27, 1.26, 1.66, side, 0.05)
        # destination board backing frame
        side_decal_box(b, under, -3.09, -1.21, 1.765, 2.13, side, 0.03)
        # board quad (UV 0..1)
        train_side_quad(b, sign_mat, -3.05, -1.25, 1.80, 1.80 + SIGN_TRAIN_H, side, side * 1.392)
    # loco roof AC unit + vents + horn
    b.box(ROOF, -3.55, -2.55, 2.42, 2.62, -0.52, 0.52)
    for vx in (-3.3, -2.8):
        b.cyl(SL, (vx, 2.62, 0.0), (vx, 2.70, 0.0), 0.18, 0.14, seg=8)
    b.box(SL, -0.9, -0.6, 2.44, 2.54, -0.34, 0.34)

    # ---------------- two coaches ----------------
    coaches = [(-8.55, -4.85), (-12.70, -9.00)]
    for ci, (x0, x1) in enumerate(coaches):
        cx = (x0 + x1) * 0.5
        b.prism(body_mat, body_prof, 0, x0, x1)
        b.prism(ROOF, roof_prof, 0, x0 - 0.03, x1 + 0.03)
        b.box(under, x0 + 0.12, x1 - 0.12, 0.58, 0.84, -1.06, 1.06)
        bogie(b, cx - 1.22, under, wheel)
        bogie(b, cx + 1.22, under, wheel)
        # gangway bellows between this coach and the vehicle ahead (toward nose)
        b.box(under, x1, x1 + 0.34, 1.05, 2.02, -0.82, 0.82)
        # roof AC units + vents
        for ax in (cx - 0.85, cx + 0.85):
            b.box(ROOF, ax - 0.48, ax + 0.48, 2.40, 2.60, -0.5, 0.5)
            b.box(SL, ax - 0.26, ax + 0.26, 2.60, 2.655, -0.3, 0.3)
        for side in (1.0, -1.0):
            side_decal_box(b, T_STRIPE, x0 + 0.14, x1 - 0.14, 0.90, 1.03, side, 0.045)
            # end doors
            for (dxa, dxb) in ((x0 + 0.08, x0 + 0.46), (x1 - 0.46, x1 - 0.08)):
                side_decal_box(b, under, dxa, dxb, 0.9, 2.08, side, 0.035)
                side_decal_box(b, SL, dxa - 0.025, dxa + 0.025, 0.9, 2.08, side, 0.055)
                side_decal_box(b, SL, dxb - 0.025, dxb + 0.025, 0.9, 2.08, side, 0.055)
                g = tglass(rng_states, 0.62, 0.2)
                side_decal_box(b, g, (dxa + dxb) * 0.5 - 0.11, (dxa + dxb) * 0.5 + 0.11, 1.32, 1.72, side, 0.055)
            # four main windows with body-colour mullions between
            for i in range(4):
                wx = x0 + 0.55 + i * 0.69 + 0.27
                g = tglass(rng_states, 0.74, 0.16)
                side_decal_box(b, g, wx - 0.27, wx + 0.27, 1.30, 1.76, side, 0.05)
            # destination board on the first coach (both sides)
            if ci == 0:
                side_decal_box(b, under, -7.64, -5.76, 1.75, 2.14, side, 0.03)
                train_side_quad(b, sign_mat, -7.6, -5.8, 1.79, 1.79 + SIGN_TRAIN_H, side, side * 1.392)
        # pantograph on the second coach
        if ci == 1:
            px = -10.25
            for pz in (-0.48, 0.48):
                for ppx in (px - 0.32, px + 0.32):
                    b.cyl(SL, (ppx, 2.46, pz), (ppx, 2.64, pz), 0.075, 0.075, seg=6)
            for pz in (-0.55, 0.55):
                b.beam(SL, (px - 0.36, 2.62, pz), (px + 0.1, 4.1, pz * 0.45), 0.05, 0.06)
                b.beam(SL, (px + 0.1, 4.1, pz * 0.45), (px - 0.35, 5.3, pz * 0.12), 0.045, 0.05)
            b.beam(SL, (px + 0.08, 4.1, -0.3), (px + 0.08, 4.1, 0.3), 0.04, 0.05)
            b.beam(SL, (px - 0.38, 5.365, -0.86), (px - 0.38, 5.365, 0.86), 0.085, 0.05)
            for hz, hs in ((-0.86, -1.0), (0.86, 1.0)):
                b.beam(SL, (px - 0.38, 5.35, hz), (px - 0.55, 5.18, hz + hs * 0.18), 0.045, 0.045)
    # rear end tail lamps (separate material bucket -> separate mesh toggled by three.js)
    if with_tail:
        for tz in (-1.14, 1.14):
            b.box(T_TAIL, -12.75, -12.70, 0.96, 1.16, tz - 0.11, tz + 0.11)


# ------------------------------------------------------------------ Blender scene


def get_or_create_material(name):
    existing = bpy.data.materials.get(name)
    if existing is not None:
        return existing
    spec = MAT_SPECS[name]
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    r, g, bl = hex_rgb(spec["color"])
    bsdf.inputs["Base Color"].default_value = (r, g, bl, 1.0)
    bsdf.inputs["Roughness"].default_value = spec.get("rough", 0.85)
    bsdf.inputs["Metallic"].default_value = spec.get("metal", 0.0)
    if "emissive" in spec:
        ehex, strength = spec["emissive"]
        er, eg, eb = hex_rgb(ehex)
        bsdf.inputs["Emission Color"].default_value = (er, eg, eb, 1.0)
        bsdf.inputs["Emission Strength"].default_value = strength
    mat.use_backface_culling = True
    mat.diffuse_color = (r, g, bl, 1.0)
    return mat


def add_mesh_object(name, bucket, material, collection, parent=None):
    mesh = bpy.data.meshes.new(name)
    verts = [(x, -z, y) for (x, y, z) in bucket["verts"]]
    mesh.from_pydata(verts, [], bucket["faces"])
    mesh.update()
    if bucket["uvs"]:
        layer = mesh.uv_layers.new(name="UVMap")
        uv = bucket["uvs"]
        for poly in mesh.polygons:
            for li in poly.loop_indices:
                vi = mesh.loops[li].vertex_index
                layer.data[li].uv = uv[vi]
    for poly in mesh.polygons:
        poly.use_smooth = False
    obj = bpy.data.objects.new(name, mesh)
    obj.data.materials.append(material)
    collection.objects.link(obj)
    if parent is not None:
        obj.parent = parent
    return obj


LOGICAL_NAMES = {
    "dyn_sign_train_a": "Sign_Train_A",
    "dyn_sign_train_b": "Sign_Train_B",
    "dyn_sign_station": "Sign_Station",
    "dyn_sign_platform": "Sign_Platform",
    "dyn_clock": "Clock_Faces",
    "mat_tail_lamp": "TailLamp",
    "mat_ground": "Env_Ground",
}


def short_mat_name(mat_name, prefix):
    if mat_name in LOGICAL_NAMES:
        return LOGICAL_NAMES[mat_name]
    label = mat_name
    if label.startswith("mat_"):
        label = label[4:]
    if label.startswith("train_"):
        label = label[6:]
    pretty = "".join(part.capitalize() for part in label.split("_"))
    return "%s_%s" % (prefix, pretty)


def parse_out_path():
    argv = sys.argv
    if "--" in argv:
        args = argv[argv.index("--") + 1:]
    else:
        args = []
    if args:
        return os.path.abspath(args[0])
    here = os.path.dirname(os.path.abspath(__file__))
    return os.path.abspath(os.path.join(here, "..", "..", "public", "models", "change-station.glb"))


def main():
    out_path = parse_out_path()
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    collection = scene.collection

    rng = random.Random(1701)
    rng_b = random.Random(2202)
    rng_trees = random.Random(3303)
    rng_sky = random.Random(4404)
    rng_a = random.Random(5505)
    rng_tb = random.Random(6606)
    rng_rake = random.Random(7707)

    env = MeshBuilder()
    build_ground_and_tracks(env)
    build_island_platform(env, rng)
    build_canopy(env)
    build_station_building(env, rng)
    build_footbridge(env, rng)
    build_far_platform(env, rng_b)
    build_catenary(env)
    build_signals(env)
    build_goods_shed(env, rng_b)
    build_water_tower(env)
    build_yard_extras(env, rng_b)
    build_parked_rake(env, rng_rake)
    build_trees(env, rng_trees)
    build_skyline(env, rng_sky)

    train_a = MeshBuilder()
    build_train(train_a, "A", TA_BODY, TA_GLOW, DYN_TA, 1, False, rng_a)
    train_b = MeshBuilder()
    build_train(train_b, "B", TB_BODY, TB_GLOW, DYN_TB, 2, True, rng_tb)

    # ---- create empties for the roots ----
    env_root = bpy.data.objects.new("Env", None)
    collection.objects.link(env_root)
    train_a_root = bpy.data.objects.new("Train_A", None)
    collection.objects.link(train_a_root)
    train_b_root = bpy.data.objects.new("Train_B", None)
    collection.objects.link(train_b_root)

    created = []
    for mat_name in sorted(env.buckets.keys()):
        bucket = env.buckets[mat_name]
        material = get_or_create_material(mat_name)
        name = short_mat_name(mat_name, "Env")
        if mat_name in ("dyn_sign_station", "dyn_sign_platform", "dyn_clock"):
            obj = add_mesh_object(name, bucket, material, collection, env_root)
        else:
            obj = add_mesh_object(name, bucket, material, collection, env_root)
        created.append((obj.name, mat_name, len(bucket["verts"]), sum(len(f) - 2 for f in bucket["faces"])))

    for (root, builder, prefix) in ((train_a_root, train_a, "Train_A"), (train_b_root, train_b, "Train_B")):
        for mat_name in sorted(builder.buckets.keys()):
            bucket = builder.buckets[mat_name]
            if not bucket["faces"]:
                continue
            material = get_or_create_material(mat_name)
            if mat_name in ("dyn_sign_train_a", "dyn_sign_train_b"):
                name = "Sign_" + prefix[-1] + "_" + ("A" if mat_name.endswith("_a") else "B")
                name = "Sign_Train_" + prefix[-1]
            elif mat_name == T_TAIL:
                name = "TailLamp_" + prefix[-1]
            else:
                name = short_mat_name(mat_name, prefix)
            obj = add_mesh_object(name, bucket, material, collection, root)
            created.append((obj.name, mat_name, len(bucket["verts"]), sum(len(f) - 2 for f in bucket["faces"])))

    # ---- export ----
    os.makedirs(os.path.dirname(out_path), exist_ok=True)
    bpy.ops.export_scene.gltf(
        filepath=out_path,
        export_format="GLB",
        use_selection=False,
        export_apply=True,
        export_yup=True,
        export_texcoords=True,
        export_normals=False,
        export_materials="EXPORT",
        export_cameras=False,
        export_lights=False,
        export_animations=False,
        export_extras=False,
        export_vertex_color="NONE",
        export_image_format="NONE",
        export_draco_mesh_compression_enable=False,
        export_skins=False,
        export_morph=False,
    )

    # ---- stats ----
    total_tris = sum(c[3] for c in created)
    total_verts = sum(c[2] for c in created)
    size = os.path.getsize(out_path)
    print("\n=== CHANGE STATION GLB ===")
    print("path: %s" % out_path)
    print("bytes: %d (%.2f MB)" % (size, size / (1024.0 * 1024.0)))
    print("objects: %d  materials: %d  tris: %d  source verts: %d" % (
        len(created), len(bpy.data.materials), total_tris, total_verts))
    for (name, mat_name, nverts, ntris) in created:
        print("  %-28s %-22s verts=%-6d tris=%d" % (name, mat_name, nverts, ntris))
    print("=== END STATS ===\n")


if __name__ == "__main__":
    main()
