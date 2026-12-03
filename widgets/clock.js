import Cairo from 'cairo';
import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import St from 'gi://St';

const ORANGE = [1, 0.62, 0.04];

export class ClockWidget {
    constructor() {
        this.actor = new St.Widget({
            style_class: 'mw-card mw-clock',
            reactive: true,
            layout_manager: new Clutter.BinLayout(),
        });
        this._area = new St.DrawingArea({x_expand: true, y_expand: true});
        this._area.connect('repaint', a => this._draw(a));
        this.actor.add_child(this._area);

        const tz = GLib.TimeZone.new_local().get_identifier() ?? '';
        const city = tz.split('/').pop().replace(/_/g, ' ');
        this._city = city.slice(0, 3).toUpperCase();

        this._timer = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 1000, () => {
            this._area.queue_repaint();
            return GLib.SOURCE_CONTINUE;
        });
    }

    _draw(area) {
        const cr = area.get_context();
        const [w, h] = area.get_surface_size();
        const cx = w / 2, cy = h / 2;
        const r = Math.min(w, h) / 2 - 2;
        const now = GLib.DateTime.new_now_local();
        const sec = now.get_second();
        const min = now.get_minute() + sec / 60;
        const hour = (now.get_hour() % 12) + min / 60;

        // Marcas de minutos
        for (let i = 0; i < 60; i++) {
            if (i % 5 === 0)
                continue;
            const a = (i / 60) * 2 * Math.PI;
            cr.setSourceRGBA(1, 1, 1, 0.28);
            cr.setLineWidth(1);
            cr.moveTo(cx + Math.sin(a) * (r - 3), cy - Math.cos(a) * (r - 3));
            cr.lineTo(cx + Math.sin(a) * (r - 7), cy - Math.cos(a) * (r - 7));
            cr.stroke();
        }

        // Números
        cr.selectFontFace('Adwaita Sans', Cairo.FontSlant.NORMAL, Cairo.FontWeight.BOLD);
        cr.setFontSize(r * 0.2);
        cr.setSourceRGBA(1, 1, 1, 0.95);
        for (let n = 1; n <= 12; n++) {
            const a = (n / 12) * 2 * Math.PI;
            const t = String(n);
            const ext = cr.textExtents(t);
            const tx = cx + Math.sin(a) * (r * 0.78);
            const ty = cy - Math.cos(a) * (r * 0.78);
            cr.moveTo(tx - ext.width / 2 - ext.xBearing, ty - ext.height / 2 - ext.yBearing);
            cr.showText(t);
        }

        // Ciudad
        cr.setFontSize(r * 0.13);
        cr.setSourceRGBA(1, 1, 1, 0.5);
        const ce = cr.textExtents(this._city);
        cr.moveTo(cx - ce.width / 2 - ce.xBearing, cy - r * 0.36);
        cr.showText(this._city);

        const hand = (angleFrac, len, width, rgba, tail = 0) => {
            const a = angleFrac * 2 * Math.PI;
            cr.setSourceRGBA(...rgba);
            cr.setLineWidth(width);
            cr.setLineCap(Cairo.LineCap.ROUND);
            cr.moveTo(cx - Math.sin(a) * tail, cy + Math.cos(a) * tail);
            cr.lineTo(cx + Math.sin(a) * len, cy - Math.cos(a) * len);
            cr.stroke();
        };

        // Horas y minutos: tramo fino + tramo grueso, como en macOS
        hand(hour / 12, r * 0.12, 2, [1, 1, 1, 1]);
        hand(hour / 12, r * 0.5, 5.5, [1, 1, 1, 1], -r * 0.12);
        hand(min / 60, r * 0.12, 2, [1, 1, 1, 1]);
        hand(min / 60, r * 0.82, 5.5, [1, 1, 1, 1], -r * 0.12);

        cr.setSourceRGBA(1, 1, 1, 1);
        cr.arc(cx, cy, 4, 0, 2 * Math.PI);
        cr.fill();

        // Segundero naranja
        hand(sec / 60, r * 0.88, 1.4, [...ORANGE, 1], r * 0.16);
        cr.setSourceRGBA(...ORANGE, 1);
        cr.arc(cx, cy, 2.6, 0, 2 * Math.PI);
        cr.fill();
        cr.setSourceRGBA(0.1, 0.1, 0.1, 1);
        cr.arc(cx, cy, 1, 0, 2 * Math.PI);
        cr.fill();

        cr.$dispose();
    }

    destroy() {
        if (this._timer)
            GLib.source_remove(this._timer);
        this._timer = 0;
        this.actor.destroy();
    }
}
