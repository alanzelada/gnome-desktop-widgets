import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Soup from 'gi://Soup?version=3.0';
import St from 'gi://St';

const REFRESH_SECS = 15 * 60;
const RETRY_SECS = 2 * 60;

// Códigos WMO de Open-Meteo → [descripción, ícono de día, ícono de noche]
const CODES = [
    [[0], 'Despejado', 'weather-clear', 'weather-clear-night'],
    [[1], 'Mayormente despejado', 'weather-few-clouds', 'weather-few-clouds-night'],
    [[2], 'Parcialmente nublado', 'weather-few-clouds', 'weather-few-clouds-night'],
    [[3], 'Nublado', 'weather-overcast'],
    [[45, 48], 'Niebla', 'weather-fog'],
    [[51, 53, 55, 56, 57], 'Llovizna', 'weather-showers-scattered'],
    [[61, 80], 'Lluvia ligera', 'weather-showers-scattered'],
    [[63, 65, 66, 67, 81, 82], 'Lluvia', 'weather-showers'],
    [[71, 73, 75, 77, 85, 86], 'Nieve', 'weather-snow'],
    [[95, 96, 99], 'Tormenta', 'weather-storm'],
];

const describe = (code, isDay) => {
    const entry = CODES.find(([codes]) => codes.includes(code));
    if (!entry)
        return ['—', 'weather-severe-alert-symbolic'];
    const [, text, dayIcon, nightIcon] = entry;
    return [text, `${!isDay && nightIcon ? nightIcon : dayIcon}-symbolic`];
};

export class WeatherWidget {
    constructor(settings) {
        this._settings = settings;
        this._session = new Soup.Session({timeout: 20});
        this._cancellable = null;
        this._timer = 0;

        this.actor = new St.BoxLayout({
            style_class: 'mw-card mw-small mw-weather',
            orientation: Clutter.Orientation.VERTICAL,
            reactive: true,
        });

        const top = new St.BoxLayout();
        this._city = new St.Label({style_class: 'mw-weather-city', x_expand: true});
        this._city.clutter_text.ellipsize = 3; // END
        this._icon = new St.Icon({style_class: 'mw-weather-icon', icon_size: 24});
        top.add_child(this._city);
        top.add_child(this._icon);

        this._temp = new St.Label({style_class: 'mw-weather-temp', y_expand: true});
        this._desc = new St.Label({style_class: 'mw-weather-desc'});
        this._desc.clutter_text.ellipsize = 3;
        this._range = new St.Label({style_class: 'mw-weather-range'});

        this.actor.add_child(top);
        this.actor.add_child(this._temp);
        this.actor.add_child(this._desc);
        this.actor.add_child(this._range);

        this._showPlaceholder('Cargando…');
        this._settings.connectObject(
            'changed::weather-latitude', () => this._refresh(),
            'changed::weather-longitude', () => this._refresh(),
            'changed::weather-fahrenheit', () => this._refresh(),
            'changed::weather-city', () => (this._city.text = this._settings.get_string('weather-city')),
            this);
        this._refresh();
    }

    _showPlaceholder(text) {
        this._city.text = this._settings.get_string('weather-city');
        this._icon.icon_name = 'weather-severe-alert-symbolic';
        this._temp.text = '--°';
        this._desc.text = text;
        this._range.text = '';
    }

    _schedule(secs) {
        if (this._timer)
            GLib.source_remove(this._timer);
        this._timer = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, secs, () => {
            this._timer = 0;
            this._refresh();
            return GLib.SOURCE_REMOVE;
        });
    }

    _refresh() {
        this._cancellable?.cancel();
        const cancellable = this._cancellable = new Gio.Cancellable();

        const lat = this._settings.get_double('weather-latitude');
        const lon = this._settings.get_double('weather-longitude');
        const params = [
            `latitude=${lat}`, `longitude=${lon}`,
            'current=temperature_2m,weather_code,is_day',
            'daily=temperature_2m_max,temperature_2m_min',
            'timezone=auto', 'forecast_days=1',
        ];
        if (this._settings.get_boolean('weather-fahrenheit'))
            params.push('temperature_unit=fahrenheit');

        const msg = Soup.Message.new('GET', `https://api.open-meteo.com/v1/forecast?${params.join('&')}`);
        this._session.send_and_read_async(msg, GLib.PRIORITY_DEFAULT, cancellable, (session, res) => {
            if (cancellable.is_cancelled())
                return;
            try {
                const bytes = session.send_and_read_finish(res);
                if (msg.get_status() !== Soup.Status.OK)
                    throw new Error(`HTTP ${msg.get_status()}`);
                this._render(JSON.parse(new TextDecoder().decode(bytes.get_data())));
                this._schedule(REFRESH_SECS);
            } catch (e) {
                console.warn(`mac-widgets: no se pudo obtener el clima: ${e}`);
                if (this._temp.text === '--°')
                    this._showPlaceholder('Sin conexión');
                this._schedule(RETRY_SECS);
            }
        });
    }

    _render(data) {
        const {current, daily} = data;
        const [text, icon] = describe(current.weather_code, current.is_day);
        const round = v => `${Math.round(v)}°`;

        this._city.text = this._settings.get_string('weather-city');
        this._icon.icon_name = icon;
        this._temp.text = round(current.temperature_2m);
        this._desc.text = text;
        this._range.text = `Máx ${round(daily.temperature_2m_max[0])}  Mín ${round(daily.temperature_2m_min[0])}`;

        if (current.is_day)
            this.actor.remove_style_class_name('mw-weather-night');
        else
            this.actor.add_style_class_name('mw-weather-night');
    }

    destroy() {
        this._settings.disconnectObject(this);
        this._cancellable?.cancel();
        this._session.abort();
        if (this._timer)
            GLib.source_remove(this._timer);
        this._timer = 0;
        this.actor.destroy();
    }
}
