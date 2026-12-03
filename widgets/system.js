import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import St from 'gi://St';

const decoder = new TextDecoder();
const read = path => {
    try {
        return decoder.decode(GLib.file_get_contents(path)[1]);
    } catch {
        return null;
    }
};

const findCpuTemp = () => {
    for (let i = 0; i < 16; i++) {
        const base = `/sys/class/hwmon/hwmon${i}`;
        const name = read(`${base}/name`)?.trim();
        if (['k10temp', 'coretemp', 'zenpower', 'cpu_thermal'].includes(name))
            return `${base}/temp1_input`;
    }
    return null;
};

class Ring {
    constructor(caption, color) {
        this.value = 0;
        this.color = color;
        this.actor = new St.BoxLayout({
            orientation: Clutter.Orientation.VERTICAL,
            x_align: Clutter.ActorAlign.CENTER,
            y_align: Clutter.ActorAlign.CENTER,
        });
        const bin = new St.Widget({layout_manager: new Clutter.BinLayout(), width: 46, height: 46});
        this._area = new St.DrawingArea({x_expand: true, y_expand: true});
        this._area.connect('repaint', a => this._draw(a));
        this.label = new St.Label({
            style_class: 'mw-sys-value',
            x_align: Clutter.ActorAlign.CENTER,
            y_align: Clutter.ActorAlign.CENTER,
        });
        bin.add_child(this._area);
        bin.add_child(this.label);
        this.actor.add_child(bin);
        this.actor.add_child(new St.Label({
            text: caption, style_class: 'mw-sys-caption',
            x_align: Clutter.ActorAlign.CENTER,
        }));
    }

    set(frac, text) {
        this.value = Math.max(0, Math.min(1, frac));
        this.label.text = text;
        this._area.queue_repaint();
    }

    _draw(area) {
        const cr = area.get_context();
        const [w, h] = area.get_surface_size();
        const lw = 5;
        const r = Math.min(w, h) / 2 - lw / 2 - 0.5;
        cr.setLineWidth(lw);
        cr.setSourceRGBA(...this.color, 0.22);
        cr.arc(w / 2, h / 2, r, 0, 2 * Math.PI);
        cr.stroke();
        if (this.value > 0) {
            cr.setLineCap(1); // ROUND
            cr.setSourceRGBA(...this.color, 1);
            const start = -Math.PI / 2;
            cr.arc(w / 2, h / 2, r, start, start + this.value * 2 * Math.PI);
            cr.stroke();
        }
        cr.$dispose();
    }
}

export class SystemWidget {
    constructor() {
        this.actor = new St.Widget({
            style_class: 'mw-card mw-small',
            reactive: true,
            layout_manager: new Clutter.GridLayout({
                column_homogeneous: true,
                row_homogeneous: true,
                column_spacing: 6,
                row_spacing: 6,
            }),
        });
        const grid = this.actor.layout_manager;
        this._cpu = new Ring('CPU', [0.19, 0.82, 0.35]);
        this._ram = new Ring('RAM', [0.04, 0.52, 1]);
        this._disk = new Ring('DISCO', [0.75, 0.35, 0.95]);
        this._temp = new Ring('TEMP', [1, 0.62, 0.04]);
        grid.attach(this._cpu.actor, 0, 0, 1, 1);
        grid.attach(this._ram.actor, 1, 0, 1, 1);
        grid.attach(this._disk.actor, 0, 1, 1, 1);
        grid.attach(this._temp.actor, 1, 1, 1, 1);

        this._tempPath = findCpuTemp();
        this._prevCpu = null;
        this._tick = 0;
        this._update();
        this._timer = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, 2, () => {
            this._update();
            return GLib.SOURCE_CONTINUE;
        });
    }

    _update() {
        // CPU
        const line = read('/proc/stat')?.split('\n')[0];
        if (line) {
            const v = line.trim().split(/\s+/).slice(1).map(Number);
            const idle = v[3] + (v[4] ?? 0);
            const total = v.reduce((a, b) => a + b, 0);
            if (this._prevCpu) {
                const dt = total - this._prevCpu.total;
                const frac = dt > 0 ? 1 - (idle - this._prevCpu.idle) / dt : 0;
                this._cpu.set(frac, `${Math.round(frac * 100)}%`);
            } else {
                this._cpu.set(0, '…');
            }
            this._prevCpu = {idle, total};
        }

        // RAM
        const mem = read('/proc/meminfo');
        if (mem) {
            const get = k => Number(mem.match(new RegExp(`^${k}:\\s+(\\d+)`, 'm'))?.[1] ?? 0);
            const total = get('MemTotal'), avail = get('MemAvailable');
            if (total)
                this._ram.set(1 - avail / total, `${Math.round((1 - avail / total) * 100)}%`);
        }

        // Disco (cada 30 s)
        if (this._tick++ % 15 === 0) {
            try {
                const info = Gio.File.new_for_path(GLib.get_home_dir())
                    .query_filesystem_info('filesystem::size,filesystem::free', null);
                const size = info.get_attribute_uint64('filesystem::size');
                const free = info.get_attribute_uint64('filesystem::free');
                if (size)
                    this._disk.set(1 - free / size, `${Math.round((1 - free / size) * 100)}%`);
            } catch {}
        }

        // Temperatura CPU (escala 0–100 °C)
        if (this._tempPath) {
            const t = Number(read(this._tempPath)) / 1000;
            if (t)
                this._temp.set(t / 100, `${Math.round(t)}°`);
        } else {
            this._temp.set(0, '–');
        }
    }

    destroy() {
        if (this._timer)
            GLib.source_remove(this._timer);
        this._timer = 0;
        this.actor.destroy();
    }
}
