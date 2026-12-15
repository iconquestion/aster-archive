"""Run python scripts/debug-level-27.py [origin] [-o directory] with matplotlib installed."""

import argparse
from collections import Counter
from http.client import HTTPConnection, HTTPSConnection
from itertools import product
from pathlib import Path
import re
from urllib.parse import urlsplit

from matplotlib.figure import Figure
from matplotlib.lines import Line2D

COLORS = {200: "#008767", 301: "#225baf", 404: "#cbd2dd", 410: "#c73538"}


def scan(connection, matrix):
    # http.client returns the original response without following Location.
    status, edges = {}, {}
    prefix = f"/api/27/{matrix}/"
    for x, y in product(range(1, 10), repeat=2):
        url = f"{prefix}{x}/{y}"
        connection.request("GET", url)
        response = connection.getresponse()
        code = response.status
        if response.read() or code not in COLORS:
            raise ValueError(f"{url}: unexpected body or status {code}")
        status[x, y] = code
        location = response.getheader("Location")
        if code == 301:
            match = re.fullmatch(prefix + r"([1-9])/([1-9])", location or "")
            if not match:
                raise ValueError(f"{url}: invalid Location {location}")
            edges[x, y] = tuple(map(int, match.groups()))
        elif location is not None:
            raise ValueError(f"{url}: unexpected Location")
    return status, edges


def resolve(status, edges):
    targets = set(edges.values())
    if len(targets) != len(edges):
        raise ValueError("Paths merge")
    ends = {}
    for start in edges.keys() - targets:
        point = start
        path = []
        while point in edges:
            path.append(point)
            point = edges[point]
        if status[point] not in (200, 410) or len(path) < 2:
            raise ValueError(f"Invalid chain from {start}")
        for node in path:
            ends[node] = status[point]
    if ends.keys() != edges.keys():
        raise ValueError("Redirect cycle")
    if any(code in (200, 410) and p not in targets for p, code in status.items()):
        raise ValueError("Isolated endpoint")
    counts = Counter(status.values())
    if counts[200] != 1 or not 2 <= counts[410] <= 4:
        raise ValueError(f"Unexpected endpoints: {counts}")
    return ends


def render(matrix, status, edges, ends, output):
    fig = Figure(figsize=(14, 4), layout="constrained")
    axes = fig.subplots(1, 4)
    for ax, title, terminal in zip(
        axes, ["All", "200", "410", "HTTP"], [None, 200, 410, None]
    ):
        ax.set(
            title=f"{matrix} / {title}",
            aspect="equal",
            xlim=(0.5, 9.5),
            ylim=(9.5, 0.5),
            xticks=range(1, 10),
            yticks=range(1, 10),
        )
        ax.tick_params(length=0, labelsize=8)
        ax.grid(color="#eef1f6")
        ax.set_axisbelow(True)
        for source, target in edges.items():
            if terminal and ends[source] != terminal:
                continue
            if title == "HTTP":
                ax.annotate(
                    "",
                    xy=target,
                    xytext=source,
                    arrowprops=dict(
                        arrowstyle="-|>",
                        color="#35445a",
                        shrinkA=3,
                        shrinkB=4,
                        connectionstyle="arc3,rad=0.08",
                    ),
                )
            else:
                ax.plot(
                    *zip(source, target),
                    color="#182e47",
                    lw=2.6,
                    solid_capstyle="round",
                )
    for point, code in status.items():
        axes[-1].scatter(
            *point,
            color=COLORS[code],
            s=9 if code == 404 else 38,
            zorder=1 if code == 404 else 4,
        )
    axes[-1].legend(
        handles=[
            Line2D([], [], marker="o", linestyle="", color=color, label=str(code))
            for code, color in COLORS.items()
        ],
        loc="upper center",
        bbox_to_anchor=(0.5, -0.08),
        ncols=4,
        fontsize=8,
        frameon=False,
    )
    fig.savefig(output / f"matrix-{matrix}.png", dpi=150)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("origin", nargs="?", default="http://localhost:8080")
    parser.add_argument("-o", "--output", type=Path, default=Path("coverage/level-27"))
    args = parser.parse_args()
    origin = urlsplit(args.origin)
    if origin.scheme not in ("http", "https") or not origin.hostname:
        parser.error("Expected an HTTP(S) origin")
    args.output.mkdir(parents=True, exist_ok=True)
    client = HTTPSConnection if origin.scheme == "https" else HTTPConnection
    connection = client(origin.hostname, origin.port, timeout=10)
    try:
        for matrix in range(1, 7):
            status, edges = scan(connection, matrix)
            ends = resolve(status, edges)
            render(matrix, status, edges, ends, args.output)
            print(matrix, dict(sorted(Counter(status.values()).items())))
    finally:
        connection.close()


if __name__ == "__main__":
    main()
