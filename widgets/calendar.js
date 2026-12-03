import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import St from 'gi://St';

const MONTHS = ['ENERO', 'FEBRERO', 'MARZO', 'ABRIL', 'MAYO', 'JUNIO', 'JULIO',
    'AGOSTO', 'SEPTIEMBRE', 'OCTUBRE', 'NOVIEMBRE', 'DICIEMBRE'];
const DAYS = ['L', 'M', 'X', 'J', 'V', 'S', 'D']; // semana empieza en lunes

export class CalendarWidget {
    constructor() {
        this.actor = new St.BoxLayout({
            style_class: 'mw-card mw-small',
            orientation: Clutter.Orientation.VERTICAL,
            reactive: true,
        });
        this._month = new St.Label({style_class: 'mw-cal-month'});
        this.actor.add_child(this._month);

        this._gridLayout = new Clutter.GridLayout({
            column_homogeneous: true,
            row_homogeneous: true,
            column_spacing: 2,
            row_spacing: 1,
        });
        this._grid = new St.Widget({layout_manager: this._gridLayout, x_expand: true});
        this.actor.add_child(this._grid);

        this._lastKey = '';
        this._update();
        this._timer = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, 30, () => {
            this._update();
            return GLib.SOURCE_CONTINUE;
        });
    }

    _update() {
        const now = GLib.DateTime.new_now_local();
        const y = now.get_year(), m = now.get_month(), d = now.get_day_of_month();
        const key = `${y}-${m}-${d}`;
        if (key === this._lastKey)
            return;
        this._lastKey = key;

        this._month.text = MONTHS[m - 1];
        this._grid.destroy_all_children();

        DAYS.forEach((t, c) => {
            this._gridLayout.attach(new St.Label({
                text: t, style_class: 'mw-cal-head',
                x_align: Clutter.ActorAlign.CENTER,
            }), c, 0, 1, 1);
        });

        const first = GLib.DateTime.new_local(y, m, 1, 0, 0, 0);
        const offset = first.get_day_of_week() - 1; // 1=lunes .. 7=domingo
        const daysInMonth = GLib.Date.get_days_in_month(m, y);
        for (let day = 1; day <= daysInMonth; day++) {
            const idx = offset + day - 1;
            const col = idx % 7, row = Math.floor(idx / 7) + 1;
            let cls = day === d ? 'mw-cal-today' : 'mw-cal-day';
            if (day !== d && col >= 5)
                cls += ' mw-cal-weekend';
            const label = new St.Label({
                text: String(day), style_class: cls,
                x_align: Clutter.ActorAlign.CENTER,
                y_align: Clutter.ActorAlign.CENTER,
            });
            this._gridLayout.attach(label, col, row, 1, 1);
        }
    }

    destroy() {
        if (this._timer)
            GLib.source_remove(this._timer);
        this._timer = 0;
        this.actor.destroy();
    }
}
