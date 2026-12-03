import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import St from 'gi://St';

import {MprisSource} from 'resource:///org/gnome/shell/ui/mpris.js';

const CACHE_DIR = GLib.build_filenamev([GLib.get_user_cache_dir(), 'mac-widgets', 'art']);

export class MusicWidget {
    constructor() {
        GLib.mkdir_with_parents(CACHE_DIR, 0o755);

        this.actor = new St.BoxLayout({
            style_class: 'mw-card mw-medium',
            reactive: true,
        });

        this._art = new St.Button({
            style_class: 'mw-art',
            child: new St.Icon({
                icon_name: 'folder-music-symbolic',
                icon_size: 48,
                style_class: 'mw-art-placeholder',
            }),
        });
        this._art.connect('clicked', () => this._player?.raise());
        this.actor.add_child(this._art);

        const info = new St.BoxLayout({
            style_class: 'mw-music-info',
            orientation: Clutter.Orientation.VERTICAL,
            x_expand: true,
        });
        this.actor.add_child(info);

        this._app = new St.Label({style_class: 'mw-music-app'});
        this._title = new St.Label({style_class: 'mw-music-title'});
        this._artist = new St.Label({style_class: 'mw-music-artist'});
        info.add_child(this._app);
        info.add_child(new St.Widget({y_expand: true}));
        info.add_child(this._title);
        info.add_child(this._artist);
        info.add_child(new St.Widget({y_expand: true}));

        const controls = new St.BoxLayout({
            style_class: 'mw-music-controls',
            x_align: Clutter.ActorAlign.START,
        });
        info.add_child(controls);

        const mkBtn = (icon, cb, extra = '') => {
            const b = new St.Button({
                style_class: `mw-music-btn ${extra}`,
                child: new St.Icon({icon_name: icon, icon_size: 16}),
            });
            b.connect('clicked', cb);
            controls.add_child(b);
            return b;
        };
        this._prev = mkBtn('media-skip-backward-symbolic', () => this._player?.previous());
        this._play = mkBtn('media-playback-start-symbolic', () => this._player?.playPause(), 'mw-music-play');
        this._next = mkBtn('media-skip-forward-symbolic', () => this._player?.next());

        this._player = null;
        this._artUrl = null;
        this._cancellable = new Gio.Cancellable();
        this._source = new MprisSource();
        this._source.connectObject(
            'player-added', (_s, p) => this._watch(p),
            'player-removed', (_s, p) => {
                p.disconnectObject(this);
                this._refresh();
            }, this);
        for (const p of this._source.players)
            this._watch(p);
        this._refresh();
    }

    _watch(player) {
        player.disconnectObject(this);
        player.connectObject('changed', () => this._refresh(), this);
        this._refresh();
    }

    _status(p) {
        try {
            return p.status;
        } catch {
            return null;
        }
    }

    _refresh() {
        if (!this.actor)
            return;
        const players = this._source.players;
        // Preferir el que está sonando; si no, mantener el actual
        const playing = players.find(p => this._status(p) === 'Playing');
        if (playing)
            this._player = playing;
        else if (!players.includes(this._player))
            this._player = players[0] ?? null;

        const p = this._player;
        if (!p) {
            this._app.text = 'MÚSICA';
            this._title.text = 'Nada sonando';
            this._artist.text = 'Abre Spotify o un reproductor';
            [this._prev, this._play, this._next].forEach(b => (b.reactive = false));
            this._play.child.icon_name = 'media-playback-start-symbolic';
            this._setArt(null);
            return;
        }

        this._app.text = (p.app?.get_name() ?? p.source?.title ?? 'Música').toUpperCase();
        this._title.text = p.trackTitle || 'Sin título';
        this._artist.text = (p.trackArtists ?? []).join(', ');
        this._play.reactive = true;
        this._prev.reactive = !!p.canGoPrevious;
        this._next.reactive = !!p.canGoNext;
        this._play.child.icon_name = this._status(p) === 'Playing'
            ? 'media-playback-pause-symbolic' : 'media-playback-start-symbolic';
        this._setArt(p.trackCoverUrl || null);
    }

    _setArt(url) {
        if (url === this._artUrl)
            return;
        this._artUrl = url;

        if (!url) {
            this._showArt(null);
            return;
        }
        if (url.startsWith('file://')) {
            this._showArt(Gio.File.new_for_uri(url).get_path());
            return;
        }

        const name = GLib.compute_checksum_for_string(GLib.ChecksumType.SHA1, url, -1);
        const dest = GLib.build_filenamev([CACHE_DIR, name]);
        if (GLib.file_test(dest, GLib.FileTest.EXISTS)) {
            this._showArt(dest);
            return;
        }
        Gio.File.new_for_uri(url).load_contents_async(this._cancellable, (f, res) => {
            try {
                const [, contents] = f.load_contents_finish(res);
                GLib.file_set_contents(dest, contents);
                if (this._artUrl === url && this.actor)
                    this._showArt(dest);
            } catch (e) {
                if (this._artUrl === url && this.actor)
                    this._showArt(null);
            }
        });
    }

    _showArt(path) {
        if (path) {
            this._art.style = `background-image: url("file://${path}");`;
            this._art.child.opacity = 0;
        } else {
            this._art.style = null;
            this._art.child.opacity = 255;
        }
    }

    destroy() {
        this._cancellable.cancel();
        this._source.disconnectObject(this);
        for (const p of this._source.players)
            p.disconnectObject(this);
        this._player?.disconnectObject(this);
        this._player = null;
        this._source = null;
        this.actor.destroy();
        this.actor = null;
    }
}
