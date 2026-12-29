"""Deterministic low-poly mesh builder in three.js world coordinates.

Everything is authored in three.js space (x along the tracks, y up, z across)
and converted to Blender space as (x, -z, y) so that the default glTF +Y-up
export lands back in three.js at identical coordinates:
    Blender (x, y, z) -> glTF / three.js (x, z, -y)

Primitives keep faces flat-shaded and closed unless a caller asks otherwise, so
the exported GLB can be rendered with back-face culling and no double-sided
materials.
"""

import math
import random

GOLDEN = (1.0 + math.sqrt(5.0)) / 2.0
ICO_T = GOLDEN
ICO_VERTS = [
    (-1, ICO_T, 0), (1, ICO_T, 0), (-1, -ICO_T, 0), (1, -ICO_T, 0),
    (0, -1, ICO_T), (0, 1, ICO_T), (0, -1, -ICO_T), (0, 1, -ICO_T),
    (ICO_T, 0, -1), (ICO_T, 0, 1), (-ICO_T, 0, -1), (-ICO_T, 0, 1),
]
ICO_FACES = [
    (0, 11, 5), (0, 5, 1), (0, 1, 7), (0, 7, 10), (0, 10, 11),
    (1, 5, 9), (5, 11, 4), (11, 10, 2), (10, 7, 6), (7, 1, 8),
    (3, 9, 4), (3, 4, 2), (3, 2, 6), (3, 6, 8), (3, 8, 9),
    (4, 9, 5), (2, 4, 11), (6, 2, 10), (8, 6, 7), (9, 8, 1),
]
ICO_NORM = math.sqrt(1.0 + ICO_T * ICO_T)


def srgb_to_linear(c):
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def hex_rgb(value):
    """'#rrggbb' -> linear (r, g, b) tuple for Blender/glTF factors."""
    text = value.lstrip("#")
    return tuple(srgb_to_linear(int(text[i:i + 2], 16) / 255.0) for i in (0, 2, 4))


def vadd(a, b):
    return (a[0] + b[0], a[1] + b[1], a[2] + b[2])


def vsub(a, b):
    return (a[0] - b[0], a[1] - b[1], a[2] - b[2])


def vmul(a, s):
    return (a[0] * s, a[1] * s, a[2] * s)


def vdot(a, b):
    return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]


def vcross(a, b):
    return (
        a[1] * b[2] - a[2] * b[1],
        a[2] * b[0] - a[0] * b[2],
        a[0] * b[1] - a[1] * b[0],
    )


def vlen(a):
    return math.sqrt(vdot(a, a))


def vnorm(a):
    length = vlen(a)
    if length < 1e-9:
        return (0.0, 0.0, 0.0)
    return (a[0] / length, a[1] / length, a[2] / length)


def newell(pts):
    nx = ny = nz = 0.0
    count = len(pts)
    for i in range(count):
        a = pts[i]
        b = pts[(i + 1) % count]
        nx += (a[1] - b[1]) * (a[2] + b[2])
        ny += (a[2] - b[2]) * (a[0] + b[0])
        nz += (a[0] - b[0]) * (a[1] + b[1])
    return (nx, ny, nz)


class MeshBuilder:
    def __init__(self):
        self.buckets = {}

    # ---------------------------------------------------------------- core

    def _bucket(self, mat, with_uv=False):
        bucket = self.buckets.get(mat)
        if bucket is None:
            bucket = {"verts": [], "faces": [], "uvs": []}
            self.buckets[mat] = bucket
        return bucket

    def _emit(self, mat, verts, faces, uvs=None):
        bucket = self._bucket(mat, uvs is not None)
        offset = len(bucket["verts"])
        if uvs is not None:
            if len(bucket["uvs"]) != offset:
                raise ValueError("mixed UV / non-UV primitives in material %s" % mat)
            bucket["uvs"].extend(uvs)
        elif bucket["uvs"]:
            raise ValueError("mixed UV / non-UV primitives in material %s" % mat)
        bucket["verts"].extend(verts)
        for item in faces:
            if isinstance(item, tuple) and len(item) == 2 and isinstance(item[0], (tuple, list)):
                indices, hint = item
            else:
                indices, hint = item, None
            idx = list(indices)
            if hint is not None:
                normal = newell([verts[i] for i in idx])
                if vdot(normal, hint) < 0:
                    idx.reverse()
            bucket["faces"].append(tuple(offset + i for i in idx))

    # ---------------------------------------------------------- flat shapes

    def poly(self, mat, pts, hint=None):
        self._emit(mat, list(pts), [(tuple(range(len(pts))), hint)])

    def quad_uv(self, mat, corners, uvs, hint=None):
        """Single textured quad; corners CCW as seen from the front."""
        self._emit(mat, list(corners), [((0, 1, 2, 3), hint)], uvs=list(uvs))

    def disc_uv(self, mat, center, right, up, radius, seg=36):
        """Textured disc facing right x up, planar UVs 0..1."""
        verts = [center]
        uvs = [(0.5, 0.5)]
        cx, cy, cz = center
        for i in range(seg):
            a = 2.0 * math.pi * i / seg
            ca, sa = math.cos(a), math.sin(a)
            verts.append((
                cx + right[0] * ca * radius + up[0] * sa * radius,
                cy + right[1] * ca * radius + up[1] * sa * radius,
                cz + right[2] * ca * radius + up[2] * sa * radius,
            ))
            uvs.append((0.5 + 0.5 * ca, 0.5 + 0.5 * sa))
        faces = [(0, 1 + i, 1 + (i + 1) % seg) for i in range(seg)]
        self._emit(mat, verts, faces, uvs=uvs)

    # -------------------------------------------------------------- volumes

    def box(self, mat, x0, x1, y0, y1, z0, z1, skip=()):
        if x0 > x1:
            x0, x1 = x1, x0
        if y0 > y1:
            y0, y1 = y1, y0
        if z0 > z1:
            z0, z1 = z1, z0
        verts = [
            (x0, y0, z0), (x1, y0, z0), (x1, y1, z0), (x0, y1, z0),
            (x0, y0, z1), (x1, y0, z1), (x1, y1, z1), (x0, y1, z1),
        ]
        faces = []
        table = {
            "-z": ((0, 1, 2, 3), (0, 0, -1)),
            "+z": ((4, 5, 6, 7), (0, 0, 1)),
            "-x": ((0, 3, 7, 4), (-1, 0, 0)),
            "+x": ((1, 2, 6, 5), (1, 0, 0)),
            "-y": ((0, 4, 5, 1), (0, -1, 0)),
            "+y": ((3, 2, 6, 7), (0, 1, 0)),
        }
        for key, (idx, hint) in table.items():
            if key not in skip:
                faces.append((idx, hint))
        self._emit(mat, verts, faces)

    def beam(self, mat, p0, p1, w, h, caps=True):
        """Box-section member from p0 to p1; w is across `u`, h across `v`."""
        d = vsub(p1, p0)
        length = vlen(d)
        if length < 1e-6:
            return
        d = vmul(d, 1.0 / length)
        ref = (0.0, 1.0, 0.0) if abs(d[1]) < 0.94 else (1.0, 0.0, 0.0)
        u = vnorm(vcross(d, ref))
        v = vcross(d, u)
        hw, hh = w * 0.5, h * 0.5
        ring = [(-1, -1), (1, -1), (1, 1), (-1, 1)]
        verts = []
        for base in (p0, p1):
            for su, sv in ring:
                verts.append((
                    base[0] + u[0] * hw * su + v[0] * hh * sv,
                    base[1] + u[1] * hw * su + v[1] * hh * sv,
                    base[2] + u[2] * hw * su + v[2] * hh * sv,
                ))
        faces = []
        for side in range(4):
            nxt = (side + 1) % 4
            su = (ring[side][0] + ring[nxt][0]) * 0.5
            sv = (ring[side][1] + ring[nxt][1]) * 0.5
            hint = (u[0] * su + v[0] * sv, u[1] * su + v[1] * sv, u[2] * su + v[2] * sv)
            faces.append(((side, nxt, 4 + nxt, 4 + side), hint))
        if caps:
            faces.append(((0, 1, 2, 3), vmul(d, -1.0)))
            faces.append(((4, 5, 6, 7), d))
        self._emit(mat, verts, faces)

    def cyl(self, mat, p0, p1, r0, r1=None, seg=8, caps=True):
        if r1 is None:
            r1 = r0
        d = vsub(p1, p0)
        length = vlen(d)
        if length < 1e-6:
            return
        d = vmul(d, 1.0 / length)
        ref = (0.0, 1.0, 0.0) if abs(d[1]) < 0.94 else (1.0, 0.0, 0.0)
        u = vnorm(vcross(d, ref))
        v = vcross(d, u)
        verts = []
        apex = r1 <= 1e-6
        for i in range(seg):
            a = 2.0 * math.pi * i / seg
            off = (u[0] * math.cos(a) + v[0] * math.sin(a),
                   u[1] * math.cos(a) + v[1] * math.sin(a),
                   u[2] * math.cos(a) + v[2] * math.sin(a))
            verts.append((p0[0] + off[0] * r0, p0[1] + off[1] * r0, p0[2] + off[2] * r0))
        if apex:
            verts.append(p1)
        else:
            for i in range(seg):
                a = 2.0 * math.pi * i / seg
                off = (u[0] * math.cos(a) + v[0] * math.sin(a),
                       u[1] * math.cos(a) + v[1] * math.sin(a),
                       u[2] * math.cos(a) + v[2] * math.sin(a))
                verts.append((p1[0] + off[0] * r1, p1[1] + off[1] * r1, p1[2] + off[2] * r1))
        faces = []
        for i in range(seg):
            j = (i + 1) % seg
            a = 2.0 * math.pi * (i + 0.5) / seg
            hint = (u[0] * math.cos(a) + v[0] * math.sin(a),
                    u[1] * math.cos(a) + v[1] * math.sin(a),
                    u[2] * math.cos(a) + v[2] * math.sin(a))
            if apex:
                faces.append(((i, j, seg), hint))
            else:
                faces.append(((i, j, seg + j, seg + i), hint))
        if caps:
            faces.append((tuple(range(seg)), vmul(d, -1.0)))
            if not apex:
                faces.append((tuple(range(seg, 2 * seg)), d))
        self._emit(mat, verts, faces)

    def cone_y(self, mat, cx, cz, y0, y1, r, seg=8):
        self.cyl(mat, (cx, y0, cz), (cx, y1, cz), r, 0.0, seg=seg, caps=True)

    def ring_z(self, mat, cx, cy, z0, z1, r_in, r_out, seg=24):
        """Hollow ring (bezel) around the z axis."""
        for i in range(seg):
            a0 = 2.0 * math.pi * i / seg
            a1 = 2.0 * math.pi * (i + 1) / seg
            c0, s0 = math.cos(a0), math.sin(a0)
            c1, s1 = math.cos(a1), math.sin(a1)
            verts = [
                (cx + c0 * r_in, cy + s0 * r_in, z0),
                (cx + c1 * r_in, cy + s1 * r_in, z0),
                (cx + c1 * r_out, cy + s1 * r_out, z0),
                (cx + c0 * r_out, cy + s0 * r_out, z0),
                (cx + c0 * r_in, cy + s0 * r_in, z1),
                (cx + c1 * r_in, cy + s1 * r_in, z1),
                (cx + c1 * r_out, cy + s1 * r_out, z1),
                (cx + c0 * r_out, cy + s0 * r_out, z1),
            ]
            am = (a0 + a1) * 0.5
            radial = (math.cos(am), math.sin(am), 0.0)
            inward = (-radial[0], -radial[1], 0.0)
            faces = [
                ((4, 5, 6, 7), (0, 0, 1 if z1 > z0 else -1)),
                ((0, 1, 2, 3), (0, 0, -1 if z1 > z0 else 1)),
                ((3, 2, 6, 7), radial),
                ((0, 4, 5, 1), inward),
            ]
            self._emit(mat, verts, faces)

    def prism(self, mat, profile, axis, a0, a1, caps=True):
        """Extrude a convex 2D profile along an axis (0=x, 1=y, 2=z).

        Profile coordinates follow cyclic order:
          axis x -> (y, z), axis y -> (z, x), axis z -> (x, y).
        """
        k = axis
        iu = (k + 1) % 3
        iv = (k + 2) % 3

        def make(a, u, v):
            p = [0.0, 0.0, 0.0]
            p[k] = a
            p[iu] = u
            p[iv] = v
            return tuple(p)

        n = len(profile)
        cu = sum(p[0] for p in profile) / n
        cv = sum(p[1] for p in profile) / n
        verts = [make(a0, u, v) for (u, v) in profile]
        verts += [make(a1, u, v) for (u, v) in profile]
        faces = []
        for i in range(n):
            j = (i + 1) % n
            mu = (profile[i][0] + profile[j][0]) * 0.5 - cu
            mv = (profile[i][1] + profile[j][1]) * 0.5 - cv
            hint = [0.0, 0.0, 0.0]
            hint[iu] = mu
            hint[iv] = mv
            faces.append(((i, j, n + j, n + i), tuple(hint)))
        if caps:
            h0 = [0.0, 0.0, 0.0]
            h0[k] = -1.0
            h1 = [0.0, 0.0, 0.0]
            h1[k] = 1.0
            faces.append((tuple(range(n)), tuple(h0)))
            faces.append((tuple(range(n, 2 * n)), tuple(h1)))
        self._emit(mat, verts, faces)

    def ico(self, mat, cx, cy, cz, rx, ry, rz, rot=0.0):
        cr, sr = math.cos(rot), math.sin(rot)
        verts = []
        for vx, vy, vz in ICO_VERTS:
            x = vx / ICO_NORM
            y = vy / ICO_NORM
            z = vz / ICO_NORM
            rx_, rz_ = x * cr - z * sr, x * sr + z * cr
            verts.append((cx + rx_ * rx, cy + y * ry, cz + rz_ * rz))
        faces = []
        for a, b, c in ICO_FACES:
            centroid = (
                (verts[a][0] + verts[b][0] + verts[c][0]) / 3.0 - cx,
                (verts[a][1] + verts[b][1] + verts[c][1]) / 3.0 - cy,
                (verts[a][2] + verts[b][2] + verts[c][2]) / 3.0 - cz,
            )
            faces.append(((a, b, c), centroid))
        self._emit(mat, verts, faces)

    # ------------------------------------------------------------- analysis

    def stats(self):
        out = {}
        for mat, bucket in self.buckets.items():
            tris = sum(len(face) - 2 for face in bucket["faces"])
            out[mat] = (len(bucket["verts"]), len(bucket["faces"]), tris)
        return out
