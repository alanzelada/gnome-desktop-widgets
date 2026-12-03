import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import St from 'gi://St';

import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {ClockWidget} from './widgets/clock.js';
import {CalendarWidget} from './widgets/calendar.js';
import {MusicWidget} from './widgets/music.js';
import {SystemWidget} from './widgets/system.js';
import {WeatherWidget} from './widgets/weather.js';

// Grilla: celdas del tamaño de un widget chico, separadas por GAP.
// Se cuenta desde la esquina superior derecha de cada monitor (columna 0 = la de más a la derecha).
const SMALL = 170, GAP = 16, MARGIN = 28;
const PITCH = SMALL + GAP;
const CONFIG_DIR = GLib.build_filenamev([GLib.get_user_config_dir(), 'mac-widgets']);
const CONFIG_FILE = GLib.build_filenamev([CONFIG_DIR, 'positions.json']);

// Orden de creación y celda por defecto (col 0 = izquierda de un bloque de 2 columnas)
const WIDGETS = [
    {id: 'clock', col: 0, row: 0, create: () => new ClockWidget()},
    {id: 'calendar', col: 1, row: 0, create: () => new CalendarWidget()},
    {id: 'music', col: 0, row: 1, create: () => new MusicWidget()},
    {id: 'system', col: 0, row: 2, create: () => new SystemWidget()},
    {id: 'weather', col: 1, row: 2, create: settings => new WeatherWidget(settings)},
];

export default class MacWidgetsExtension extends Extension {
    enable() {
        this._settings = this.getSettings();
        this._positions = this._loadPositions();
        this._widgets = [];

        // Marco que muestra en qué celda va a caer el widget mientras se arrastra
        this._dropTarget = new St.Widget({style_class: 'mw-drop-target', visible: false});
        Main.layoutManager._backgroundGroup.add_child(this._dropTarget);

        this._syncWidgets();

        this._settings.connectObject(
            'changed::enabled-widgets', () => this._syncWidgets(),
            'changed::reset-positions', () => this._resetPositions(),
            this);
        Main.layoutManager.connectObject('monitors-changed', () => this._placeAll(), this);
    }

    disable() {
        Main.layoutManager.disconnectObject(this);
        this._settings?.disconnectObject(this);
        this._settings = null;
        // Si quedó un guardado pendiente, hacerlo ahora para no perder la última posición
        if (this._saveId) {
            GLib.source_remove(this._saveId);
            this._saveId = 0;
            this._savePositions();
        }
        for (const item of this._widgets ?? [])
            item.w.destroy();
        this._widgets = null;
        this._dropTarget?.destroy();
        this._dropTarget = null;
    }

    _syncWidgets() {
        const enabled = new Set(this._settings.get_strv('enabled-widgets'));

        // Quitar los desactivados
        this._widgets = this._widgets.filter(item => {
            if (enabled.has(item.id))
                return true;
            item.w.destroy();
            return false;
        });

        // Crear los activados que falten, respetando el orden de WIDGETS
        // Encima del fondo de pantalla, debajo de todas las ventanas
        const group = Main.layoutManager._backgroundGroup;
        for (const def of WIDGETS) {
            if (!enabled.has(def.id) || this._widgets.some(i => i.id === def.id))
                continue;
            const item = {...def, w: def.create(this._settings), cell: null};
            group.add_child(item.w.actor);
            this._makeDraggable(item);
            this._place(item);
            this._widgets.push(item);
        }
    }

    _resetPositions() {
        this._positions = {};
        this._queueSave();
        if (!Main.layoutManager.primaryMonitor)
            return;
        for (const item of this._widgets)
            item.cell = null;
        for (const item of this._widgets) {
            const cell = this._freeCell(item, this._cellAt(item.w.actor, ...this._defaultPosition(item)));
            item.cell = cell;
            const [x, y] = this._cellXY(cell);
            item.w.actor.ease({x, y, duration: 250, mode: Clutter.AnimationMode.EASE_OUT_QUAD});
        }
    }

    _defaultPosition(item) {
        const g = this._grid(Main.layoutManager.primaryIndex);
        // Bloque de 2 columnas pegado a la derecha: col 0 cae en la columna 1 de la grilla
        return [g.ox - (1 - item.col) * PITCH, g.oy + item.row * PITCH];
    }

    // --- Grilla ---

    _grid(monIndex) {
        const lm = Main.layoutManager;
        const m = lm.monitors[monIndex];
        const panelH = monIndex === lm.primaryIndex ? (Main.panel?.height ?? 32) : 0;
        const ox = m.x + m.width - MARGIN - SMALL; // x de la columna 0 (la de la derecha)
        const oy = m.y + panelH + MARGIN; // y de la fila 0
        return {
            m, ox, oy,
            cols: Math.max(1, Math.floor((ox - m.x) / PITCH) + 1),
            rows: Math.max(1, Math.floor((m.y + m.height - oy - SMALL) / PITCH) + 1),
        };
    }

    _spans(actor) {
        return [
            Math.max(1, Math.round((actor.width + GAP) / PITCH)),
            Math.max(1, Math.round((actor.height + GAP) / PITCH)),
        ];
    }

    _monitorAt(x, y) {
        const lm = Main.layoutManager;
        const i = lm.monitors.findIndex(mo => x >= mo.x && x < mo.x + mo.width &&
            y >= mo.y && y < mo.y + mo.height);
        return i >= 0 ? i : lm.primaryIndex;
    }

    // Celda más cercana a la posición (x, y) de la esquina del widget.
    // c es la columna de la celda izquierda del widget; ocupa c, c-1, …, c-cs+1.
    _cellAt(actor, x, y) {
        const [cs, rs] = this._spans(actor);
        const mon = this._monitorAt(x + actor.width / 2, y + actor.height / 2);
        const g = this._grid(mon);
        const clamp = (v, lo, hi) => Math.min(Math.max(v, lo), Math.max(lo, hi));
        return {
            mon, cs, rs,
            c: clamp(Math.round((g.ox - x) / PITCH), cs - 1, g.cols - 1),
            r: clamp(Math.round((y - g.oy) / PITCH), 0, g.rows - rs),
        };
    }

    _cellXY(cell) {
        const g = this._grid(cell.mon);
        return [g.ox - cell.c * PITCH, g.oy + cell.r * PITCH];
    }

    _overlaps(a, b) {
        return a.mon === b.mon &&
            a.c - a.cs < b.c && b.c - b.cs < a.c &&
            a.r < b.r + b.rs && b.r < a.r + a.rs;
    }

    // La celda libre más cercana a la deseada (para que los widgets no se encimen)
    _freeCell(item, want) {
        const others = this._widgets.filter(i => i !== item && i.cell).map(i => i.cell);
        const g = this._grid(want.mon);
        let best = null, bestD = Infinity;
        for (let c = want.cs - 1; c < g.cols; c++) {
            for (let r = 0; r <= g.rows - want.rs; r++) {
                const cell = {...want, c, r};
                if (others.some(o => this._overlaps(cell, o)))
                    continue;
                const d = (c - want.c) ** 2 + (r - want.r) ** 2;
                if (d < bestD) {
                    best = cell;
                    bestD = d;
                }
            }
        }
        return best ?? want;
    }

    _place(item) {
        // Al iniciar la sesión puede no haber monitores todavía: 'monitors-changed' los ubica después
        if (!Main.layoutManager.primaryMonitor)
            return;
        const saved = this._positions[item.id];
        const [x, y] = saved ? [saved.x, saved.y] : this._defaultPosition(item);
        item.cell = this._freeCell(item, this._cellAt(item.w.actor, x, y));
        item.w.actor.set_position(...this._cellXY(item.cell));
    }

    _placeAll() {
        for (const item of this._widgets)
            item.cell = null;
        for (const item of this._widgets)
            this._place(item);
    }

    _makeDraggable(item) {
        const actor = item.w.actor;
        const pan = new Clutter.PanGesture({required_button: Clutter.BUTTON_PRIMARY});
        let start = null, target = null;

        const showTarget = () => {
            const [x, y] = this._cellXY(target);
            const t = this._dropTarget;
            if (!t.visible) {
                t.set_position(x, y);
                t.show();
            } else {
                t.ease({x, y, duration: 100, mode: Clutter.AnimationMode.EASE_OUT_QUAD});
            }
        };

        pan.connect('recognize', () => {
            const p = pan.get_centroid_abs();
            start = {px: p.x, py: p.y, ax: actor.x, ay: actor.y};
            item.cell = null; // su celda queda libre mientras se arrastra
            target = null;
            actor.add_style_pseudo_class('dragging');
            const parent = actor.get_parent();
            parent?.set_child_above_sibling(actor, null);
            this._dropTarget.set_size(actor.width, actor.height);
            parent?.set_child_below_sibling(this._dropTarget, actor);
        });
        pan.connect('pan-update', () => {
            if (!start)
                return;
            const p = pan.get_centroid_abs();
            const x = Math.round(start.ax + p.x - start.px);
            const y = Math.round(start.ay + p.y - start.py);
            actor.set_position(x, y);
            const cell = this._freeCell(item, this._cellAt(actor, x, y));
            if (!target || cell.mon !== target.mon || cell.c !== target.c || cell.r !== target.r) {
                target = cell;
                showTarget();
            }
        });
        const finish = () => {
            if (!start)
                return;
            start = null;
            actor.remove_style_pseudo_class('dragging');
            this._dropTarget.remove_all_transitions();
            this._dropTarget.hide();
            item.cell = target ?? this._freeCell(item, this._cellAt(actor, actor.x, actor.y));
            target = null;
            const [x, y] = this._cellXY(item.cell);
            actor.ease({x, y, duration: 160, mode: Clutter.AnimationMode.EASE_OUT_QUAD});
            this._positions[item.id] = {x, y};
            this._queueSave();
        };
        pan.connect('end', finish);
        pan.connect('cancel', finish);
        actor.add_action(pan);
    }

    _loadPositions() {
        try {
            const [, data] = GLib.file_get_contents(CONFIG_FILE);
            return JSON.parse(new TextDecoder().decode(data)) ?? {};
        } catch {
            return {};
        }
    }

    _queueSave() {
        if (this._saveId)
            GLib.source_remove(this._saveId);
        this._saveId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 500, () => {
            this._saveId = 0;
            this._savePositions();
            return GLib.SOURCE_REMOVE;
        });
    }

    _savePositions() {
        try {
            GLib.mkdir_with_parents(CONFIG_DIR, 0o755);
            GLib.file_set_contents(CONFIG_FILE, JSON.stringify(this._positions, null, 2));
        } catch (e) {
            console.error(`mac-widgets: no se pudo guardar posiciones: ${e}`);
        }
    }
}
