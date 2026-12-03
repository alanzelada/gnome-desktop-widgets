import Adw from 'gi://Adw';
import GLib from 'gi://GLib';
import Gtk from 'gi://Gtk';
import Soup from 'gi://Soup?version=3.0';

import {ExtensionPreferences} from 'resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js';

const WIDGETS = [
    ['clock', 'Reloj', 'Reloj analógico con la hora local'],
    ['calendar', 'Calendario', 'Mes actual con el día de hoy marcado'],
    ['music', 'Música', 'Lo que se está reproduciendo, con controles'],
    ['system', 'Sistema', 'Uso de CPU, RAM, disco y temperatura'],
    ['weather', 'Clima', 'Temperatura y estado del tiempo de tu ciudad'],
];

export default class MacWidgetsPreferences extends ExtensionPreferences {
    fillPreferencesWindow(window) {
        const settings = this.getSettings();
        window._settings = settings;
        window.set_default_size(560, 720);

        const page = new Adw.PreferencesPage({title: 'Widgets', icon_name: 'view-grid-symbolic'});
        window.add(page);

        // --- Widgets visibles ---
        const shown = new Adw.PreferencesGroup({
            title: 'Widgets visibles',
            description: 'Elegí qué widgets aparecen en el escritorio',
        });
        page.add(shown);

        const rows = new Map();
        const syncRows = () => {
            const enabled = settings.get_strv('enabled-widgets');
            for (const [id, row] of rows)
                row.active = enabled.includes(id);
        };
        for (const [id, title, subtitle] of WIDGETS) {
            const row = new Adw.SwitchRow({title, subtitle});
            row.connect('notify::active', () => {
                const enabled = settings.get_strv('enabled-widgets');
                const has = enabled.includes(id);
                if (row.active && !has)
                    settings.set_strv('enabled-widgets', [...enabled, id]);
                else if (!row.active && has)
                    settings.set_strv('enabled-widgets', enabled.filter(e => e !== id));
            });
            rows.set(id, row);
            shown.add(row);
        }
        syncRows();
        settings.connect('changed::enabled-widgets', syncRows);

        // --- Clima ---
        const weather = new Adw.PreferencesGroup({title: 'Clima'});
        page.add(weather);

        const current = new Adw.ActionRow({title: 'Ciudad actual'});
        const updateCurrent = () => (current.subtitle = settings.get_string('weather-city'));
        updateCurrent();
        settings.connect('changed::weather-city', updateCurrent);
        weather.add(current);

        const search = new Adw.EntryRow({title: 'Buscar otra ciudad', show_apply_button: true});
        weather.add(search);

        const fahrenheit = new Adw.SwitchRow({title: 'Mostrar en °F', subtitle: 'Por defecto se usa °C'});
        settings.bind('weather-fahrenheit', fahrenheit, 'active', 0);
        weather.add(fahrenheit);

        const results = new Adw.PreferencesGroup({visible: false});
        page.add(results);
        let resultRows = [];
        const clearResults = () => {
            resultRows.forEach(r => results.remove(r));
            resultRows = [];
        };
        const addResultRow = row => {
            results.add(row);
            resultRows.push(row);
        };

        const session = new Soup.Session({timeout: 15});
        const doSearch = () => {
            const name = search.text.trim();
            if (!name)
                return;
            clearResults();
            results.title = 'Buscando…';
            results.visible = true;

            const url = 'https://geocoding-api.open-meteo.com/v1/search?count=6&language=es&name=' +
                GLib.Uri.escape_string(name, null, false);
            const msg = Soup.Message.new('GET', url);
            session.send_and_read_async(msg, GLib.PRIORITY_DEFAULT, null, (s, res) => {
                let places = [];
                try {
                    const bytes = s.send_and_read_finish(res);
                    places = JSON.parse(new TextDecoder().decode(bytes.get_data())).results ?? [];
                } catch (e) {
                    results.title = 'No se pudo buscar (¿sin conexión?)';
                    return;
                }
                results.title = places.length ? 'Elegí la ciudad' : 'No se encontraron ciudades';
                for (const p of places) {
                    const region = [p.admin1, p.country].filter(Boolean).join(', ');
                    const row = new Adw.ActionRow({title: p.name, subtitle: region, activatable: true});
                    row.add_suffix(new Gtk.Image({icon_name: 'go-next-symbolic'}));
                    row.connect('activated', () => {
                        settings.set_double('weather-latitude', p.latitude);
                        settings.set_double('weather-longitude', p.longitude);
                        settings.set_string('weather-city', p.name);
                        search.text = '';
                        clearResults();
                        results.visible = false;
                    });
                    addResultRow(row);
                }
            });
        };
        search.connect('apply', doSearch);
        search.connect('entry-activated', doSearch);

        // --- Posiciones ---
        const positions = new Adw.PreferencesGroup({
            title: 'Posiciones',
            description: 'Los widgets se mueven arrastrándolos en el escritorio y se acomodan solos en una grilla',
        });
        page.add(positions);
        const reset = new Adw.ButtonRow({title: 'Restablecer posiciones'});
        reset.connect('activated', () =>
            settings.set_int('reset-positions', settings.get_int('reset-positions') + 1));
        positions.add(reset);

        window.connect('close-request', () => session.abort());
    }
}
