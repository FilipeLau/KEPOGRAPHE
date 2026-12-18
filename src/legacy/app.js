// Código da v26, movido sem alterações de lógica. Será fatiado em módulos na Fase 1.
        (function () {
            const firebaseConfig = {
                apiKey: "AIzaSyDOORQU-cL-5bsPM5wmjOMt8UM68sX20DM",
                authDomain: "estante-de-sermoes.firebaseapp.com",
                projectId: "estante-de-sermoes",
                storageBucket: "estante-de-sermoes.firebasestorage.app",
                messagingSenderId: "187663560698",
                appId: "1:187663560698:web:d8e2d9eb340b8d4a83fe43",
                measurementId: "G-4GL7K39VTT"
            };

            const DRIVE_CONFIG = {
                clientId: "187663560698-jg3caet89n1v1lugkahmf1t2up4sh0pq.apps.googleusercontent.com",
                pickerApiKey: "AIzaSyD2qvIR3rbpF-CQgIieqdLdxqY6Yfg7mdU",
                appId: "187663560698",
                scope: "https://www.googleapis.com/auth/drive.file https://www.googleapis.com/auth/drive.readonly",
                folderName: "Estante de Sermões"
            };

            if (!firebase.apps.length) {
                firebase.initializeApp(firebaseConfig);
            }
            const auth = firebase.auth();
            const db = firebase.firestore();

            db.enablePersistence({ synchronizeTabs: true }).catch((err) => {
                if (err.code === 'failed-precondition') {
                    console.warn('Persistência offline ativa em outra aba.');
                } else if (err.code === 'unimplemented') {
                    console.warn('Ambiente atual não suporta persistência offline.');
                }
            });

            const googleProvider = new firebase.auth.GoogleAuthProvider();
            googleProvider.setCustomParameters({ prompt: 'select_account' });

            const PRIMARY_LOCAL_KEY = 'estante_sermoes_v1';
            const LEGACY_LOCAL_KEY = 'homilia_shelf_sermons_v1';
            const GEMINI_API_KEY_STORAGE = 'homilia_shelf_gemini_api_key_v1';

            // Data local (YYYY-MM-DD) no fuso do dispositivo.
            // Evita o bug de toISOString(), que devolve a data em UTC e "adianta" o dia à noite no Brasil.
            function getLocalIsoDate(d = new Date()) {
                const y = d.getFullYear();
                const m = String(d.getMonth() + 1).padStart(2, '0');
                const day = String(d.getDate()).padStart(2, '0');
                return `${y}-${m}-${day}`;
            }

            class SermonRepository {
                constructor() {
                    this.mode = 'local';
                    this.userId = null;
                    this.sermonsCache = [];
                    this.calendarCache = [];
                    this.unsubscribeSnapshot = null;
                    this.unsubscribeCalendar = null;
                    this.onChangeCallback = null;
                    this.onPermissionErrorCallback = null;
                }

                setListeners({ onChange, onPermissionError }) {
                    this.onChangeCallback = onChange;
                    this.onPermissionErrorCallback = onPermissionError;
                }

                _setSyncStatus(state, detail = '') {
                    const badge = document.getElementById('syncStatusBadge');
                    if (!badge) return;
                    const states = {
                        syncing: ['bg-amber-100 text-amber-800 border-amber-200', 'fa-rotate fa-spin', 'Sincronizando'],
                        connected: ['bg-emerald-100 text-emerald-800 border-emerald-200', 'fa-cloud', 'Sincronizado'],
                        offline: ['bg-rose-100 text-rose-800 border-rose-200', 'fa-cloud-slash', 'Sem conexão'],
                        error: ['bg-rose-100 text-rose-800 border-rose-200', 'fa-triangle-exclamation', 'Falha na sincronização'],
                        cached: ['bg-amber-100 text-amber-800 border-amber-200', 'fa-database', 'Dados locais']
                    };
                    const item = states[state] || states.syncing;
                    badge.className = `text-[11px] font-medium px-2.5 py-0.5 rounded-full border inline-flex items-center gap-1.5 ${item[0]}`;
                    badge.innerHTML = `<i class="fa-solid ${item[1]} text-[10px]"></i><span>${item[2]}</span>`;
                    badge.title = detail || item[2];
                }

                connectCloud(userId) {
                    this.disconnectCloud();
                    this.mode = 'cloud';
                    this.userId = userId;
                    this.sermonsCache = [];
                    this.calendarCache = [];

                    const sermonsRef = db.collection('users').doc(userId).collection('sermons');

                    this.unsubscribeSnapshot = sermonsRef.onSnapshot(
                        (snapshot) => {
                            const items = [];
                            snapshot.forEach((docSnap) => {
                                items.push({
                                    id: docSnap.id,
                                    ...docSnap.data()
                                });
                            });
                            items.sort((a, b) => new Date(b.updatedAt || 0) - new Date(a.updatedAt || 0));
                            this.sermonsCache = items;
                            this._setSyncStatus(snapshot.metadata?.fromCache ? 'cached' : 'connected', snapshot.metadata?.fromCache ? 'Exibindo dados locais; aguardando sincronização.' : 'Dados sincronizados com o Firestore.');

                            if (this.onChangeCallback) {
                                this.onChangeCallback(this.sermonsCache);
                            }
                        },
                        (error) => {
                            console.error('Erro no onSnapshot do Firestore:', error);
                            this._setSyncStatus(error.code === 'unavailable' ? 'offline' : 'error', error.message || 'Falha ao sincronizar os sermões.');
                            if (error.code === 'permission-denied' && this.onPermissionErrorCallback) {
                                this.onPermissionErrorCallback();
                            }
                        }
                    );

                    this._subscribeCalendar(userId);
                }

                // Agenda (eventos avulsos) sincronizada em users/{uid}/calendar
                _subscribeCalendar(userId) {
                    const calRef = db.collection('users').doc(userId).collection('calendar');

                    this.unsubscribeCalendar = calRef.onSnapshot(
                        (snapshot) => {
                            const items = [];
                            snapshot.forEach((docSnap) => {
                                items.push({ id: docSnap.id, ...docSnap.data() });
                            });
                            this.calendarCache = items;
                            if (snapshot.metadata?.fromCache) this._setSyncStatus('cached', 'Agenda carregada do cache local.');
                            if (this.onChangeCallback) {
                                this.onChangeCallback(this.sermonsCache);
                            }
                        },
                        (error) => {
                            console.error('Erro no onSnapshot da agenda:', error);
                            this._setSyncStatus(error.code === 'unavailable' ? 'offline' : 'error', error.message || 'Falha ao sincronizar a agenda.');
                            if (error.code === 'permission-denied' && this.onPermissionErrorCallback) {
                                this.onPermissionErrorCallback();
                            }
                        }
                    );

                    this._migrateLocalCalendar(userId);
                }

                // Envia para o Firestore os agendamentos que ficaram só neste aparelho (versão anterior)
                async _migrateLocalCalendar(userId) {
                    const key = `estante_calendar_v1_${userId}`;
                    try {
                        const raw = localStorage.getItem(key);
                        if (!raw) return;
                        const local = JSON.parse(raw);
                        const valid = Array.isArray(local) ? local.filter(ev => ev && ev.id && ev.date) : [];
                        if (valid.length) {
                            const calRef = db.collection('users').doc(userId).collection('calendar');
                            const batch = db.batch();
                            const now = new Date().toISOString();
                            valid.forEach((ev) => {
                                const { id, ...data } = ev;
                                batch.set(calRef.doc(id), { ...data, updatedAt: now }, { merge: true });
                            });
                            await batch.commit();
                        }
                        localStorage.removeItem(key);
                    } catch (err) {
                        // Mantém os dados locais para tentar de novo (ex.: regras do Firestore ainda não atualizadas)
                        console.error('Erro ao migrar agenda local para o Firestore:', err);
                    }
                }

                disconnectCloud() {
                    if (this.unsubscribeSnapshot) {
                        this.unsubscribeSnapshot();
                        this.unsubscribeSnapshot = null;
                    }
                    if (this.unsubscribeCalendar) {
                        this.unsubscribeCalendar();
                        this.unsubscribeCalendar = null;
                    }
                    this.calendarCache = [];
                    this.userId = null;
                }

                connectLocal() {
                    this.disconnectCloud();
                    this.mode = 'local';
                    this.userId = null;
                    this._ensureSeedIfEmpty();
                    this.sermonsCache = this._readLocal();
                    if (this.onChangeCallback) {
                        this.onChangeCallback(this.sermonsCache);
                    }
                }

                async getDriveFolderId() {
                    if (this.mode !== 'cloud' || !this.userId) return null;
                    const docSnap = await db.collection('users').doc(this.userId).collection('config').doc('drive').get();
                    return docSnap.exists ? (docSnap.data().folderId || null) : null;
                }

                async saveDriveFolderId(folderId) {
                    if (this.mode !== 'cloud' || !this.userId) return;
                    await db.collection('users').doc(this.userId).collection('config').doc('drive').set({
                        folderId,
                        updatedAt: new Date().toISOString()
                    }, { merge: true });
                }

                getLocalSermonsForMigration() {
                    try {
                        const primary = localStorage.getItem(PRIMARY_LOCAL_KEY);
                        if (primary) {
                            const parsed = JSON.parse(primary);
                            if (Array.isArray(parsed) && parsed.length > 0) return parsed;
                        }
                        const legacy = localStorage.getItem(LEGACY_LOCAL_KEY);
                        if (legacy) {
                            const parsed = JSON.parse(legacy);
                            if (Array.isArray(parsed) && parsed.length > 0) return parsed;
                        }
                    } catch (err) {
                        console.error('Erro ao ler sermões locais para migração:', err);
                    }
                    return [];
                }

                _readLocal() {
                    try {
                        const raw = localStorage.getItem(PRIMARY_LOCAL_KEY) || localStorage.getItem(LEGACY_LOCAL_KEY);
                        const list = raw ? JSON.parse(raw) : [];
                        return Array.isArray(list)
                            ? list.sort((a, b) => new Date(b.updatedAt || 0) - new Date(a.updatedAt || 0))
                            : [];
                    } catch (err) {
                        console.error('Erro ao ler localStorage:', err);
                        return [];
                    }
                }

                _writeLocal(list) {
                    localStorage.setItem(PRIMARY_LOCAL_KEY, JSON.stringify(list));
                    this.sermonsCache = [...list].sort((a, b) => new Date(b.updatedAt || 0) - new Date(a.updatedAt || 0));
                    if (this.onChangeCallback) {
                        this.onChangeCallback(this.sermonsCache);
                    }
                }

                _ensureSeedIfEmpty() {
                    const existing = localStorage.getItem(PRIMARY_LOCAL_KEY) || localStorage.getItem(LEGACY_LOCAL_KEY);
                    if (!existing) {
                        const sample = [
                            {
                                id: 'sermon-demo-1',
                                title: 'Nenhuma Condenação: A Liberdade no Espírito',
                                scripture: 'Romanos 8:1-11',
                                series: 'Fundamentos da Graça',
                                tags: ['Graça', 'Espírito Santo', 'Justificação'],
                                status: 'Pregado',
                                driveUrl: 'https://docs.google.com/document/u/0/',
                                driveFileId: '',
                                driveFolderId: '',
                                summary: 'Em Cristo, o crente deixa de viver sob condenação e passa a caminhar segundo o Espírito.\n1. A sentença encerrada em Cristo\n2. A obra redentora além da Lei\n3. A vida guiada pelo Espírito',
                                preachingHistory: [
                                    {
                                        id: 'log-demo-1',
                                        date: '2026-09-13',
                                        location: 'Igreja Batista Esperança',
                                        notes: 'Culto dominical à noite; duração de 40 minutos.'
                                    }
                                ],
                                createdAt: '2026-03-10T10:00:00Z',
                                updatedAt: '2026-09-13T22:00:00Z'
                            }
                        ];
                        localStorage.setItem(PRIMARY_LOCAL_KEY, JSON.stringify(sample));
                    }
                }

                getAll() {
                    return [...this.sermonsCache];
                }

                getById(id) {
                    return this.sermonsCache.find(s => s.id === id) || null;
                }

                async save(sermonData) {
                    const now = new Date().toISOString();

                    if (this.mode === 'cloud' && this.userId) {
                        const sermonsRef = db.collection('users').doc(this.userId).collection('sermons');
                        if (sermonData.id) {
                            const { id, ...fields } = sermonData;
                            await sermonsRef.doc(id).update({
                                ...fields,
                                updatedAt: now
                            });
                            return id;
                        } else {
                            const { id, ...fields } = sermonData;
                            const docRef = await sermonsRef.add({
                                ...fields,
                                preachingHistory: [],
                                createdAt: now,
                                updatedAt: now
                            });
                            return docRef.id;
                        }
                    }

                    const list = this._readLocal();
                    if (sermonData.id) {
                        const idx = list.findIndex(s => s.id === sermonData.id);
                        if (idx !== -1) {
                            list[idx] = { ...list[idx], ...sermonData, updatedAt: now };
                        }
                        this._writeLocal(list);
                        return sermonData.id;
                    } else {
                        const newId = 'sermon-' + Date.now();
                        list.unshift({
                            ...sermonData,
                            id: newId,
                            preachingHistory: [],
                            createdAt: now,
                            updatedAt: now
                        });
                        this._writeLocal(list);
                        return newId;
                    }
                }

                async delete(id) {
                    if (this.mode === 'cloud' && this.userId) {
                        await db.collection('users').doc(this.userId).collection('sermons').doc(id).delete();
                        return;
                    }
                    const filtered = this._readLocal().filter(s => s.id !== id);
                    this._writeLocal(filtered);
                }

                async addPreachingLog(sermonId, logEntry) {
                    const sermon = this.getById(sermonId);
                    if (!sermon) return null;

                    // Idempotente: se o registro com este id já existe (ex.: outro dispositivo converteu antes), não duplica
                    if (logEntry.id && (sermon.preachingHistory || []).some(l => l.id === logEntry.id)) {
                        return sermon;
                    }

                    const newLog = {
                        id: logEntry.id || ('log-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6)),
                        date: logEntry.date,
                        time: logEntry.time ? logEntry.time.trim() : '',
                        location: logEntry.location.trim(),
                        notes: logEntry.notes ? logEntry.notes.trim() : ''
                    };

                    const updatedHistory = [...(sermon.preachingHistory || []), newLog]
                        .sort((a, b) => new Date(b.date) - new Date(a.date));
                    const now = new Date().toISOString();

                    if (this.mode === 'cloud' && this.userId) {
                        await db.collection('users').doc(this.userId).collection('sermons').doc(sermonId).update({
                            preachingHistory: updatedHistory,
                            status: 'Pregado',
                            updatedAt: now
                        });
                        return { ...sermon, preachingHistory: updatedHistory, status: 'Pregado', updatedAt: now };
                    }

                    const list = this._readLocal();
                    const idx = list.findIndex(s => s.id === sermonId);
                    if (idx !== -1) {
                        list[idx].preachingHistory = updatedHistory;
                        list[idx].status = 'Pregado';
                        list[idx].updatedAt = now;
                        this._writeLocal(list);
                        return list[idx];
                    }
                    return null;
                }

                async deletePreachingLog(sermonId, logId) {
                    const sermon = this.getById(sermonId);
                    if (!sermon) return null;

                    const updatedHistory = (sermon.preachingHistory || []).filter(l => l.id !== logId);
                    const now = new Date().toISOString();

                    if (this.mode === 'cloud' && this.userId) {
                        await db.collection('users').doc(this.userId).collection('sermons').doc(sermonId).update({
                            preachingHistory: updatedHistory,
                            updatedAt: now
                        });
                        return { ...sermon, preachingHistory: updatedHistory, updatedAt: now };
                    }

                    const list = this._readLocal();
                    const idx = list.findIndex(s => s.id === sermonId);
                    if (idx !== -1) {
                        list[idx].preachingHistory = updatedHistory;
                        list[idx].updatedAt = now;
                        this._writeLocal(list);
                        return list[idx];
                    }
                    return null;
                }

                _calendarKey() {
                    return this.mode === 'cloud' && this.userId
                        ? `estante_calendar_v1_${this.userId}`
                        : 'estante_calendar_v1_local';
                }

                getCalendarEvents() {
                    const events = [];
                    const nowIsoDate = getLocalIsoDate();

                    // 1. Eventos vindos do histórico de pregações dos sermões
                    for (const sermon of this.sermonsCache) {
                        for (const log of (sermon.preachingHistory || [])) {
                            if (!log.date) continue;
                            events.push({
                                id: `sermon-log:${sermon.id}:${log.id}`,
                                source: 'sermon',
                                sermonId: sermon.id,
                                logId: log.id,
                                date: log.date,
                                time: log.time || '',
                                location: log.location || '',
                                notes: log.notes || '',
                                sermonTitle: sermon.title || 'Sem título',
                                scripture: sermon.scripture || '',
                                isFuture: log.date > nowIsoDate
                            });
                        }
                    }

                    // 2. Eventos avulsos / agendas registradas diretamente no calendário
                    for (const ev of this._readStandaloneEvents()) {
                        if (!ev.date) continue;
                        const linkedSermon = ev.sermonId ? this.getById(ev.sermonId) : null;
                        events.push({
                            id: ev.id,
                            source: 'standalone',
                            sermonId: ev.sermonId || '',
                            logId: null,
                            date: ev.date,
                            time: ev.time || '',
                            location: ev.location || '',
                            notes: ev.notes || '',
                            sermonTitle: linkedSermon ? (linkedSermon.title || 'Sem título') : '',
                            scripture: linkedSermon ? (linkedSermon.scripture || '') : '',
                            isFuture: ev.date > nowIsoDate
                        });
                    }

                    return events.sort((a, b) => {
                        const cmpDate = a.date.localeCompare(b.date);
                        if (cmpDate !== 0) return cmpDate;
                        return (a.time || '').localeCompare(b.time || '');
                    });
                }

                _readStandaloneEvents() {
                    if (this.mode === 'cloud' && this.userId) {
                        return [...this.calendarCache];
                    }
                    try {
                        const raw = localStorage.getItem(this._calendarKey());
                        const parsed = raw ? JSON.parse(raw) : [];
                        return Array.isArray(parsed) ? parsed : [];
                    } catch (err) {
                        return [];
                    }
                }

                async _upsertStandaloneEvent(entry) {
                    if (this.mode === 'cloud' && this.userId) {
                        const { id, ...data } = entry;
                        const idx = this.calendarCache.findIndex(e => e.id === id);
                        if (idx !== -1) this.calendarCache[idx] = entry; else this.calendarCache.push(entry);
                        await db.collection('users').doc(this.userId).collection('calendar').doc(id)
                            .set({ ...data, updatedAt: new Date().toISOString() });
                        return;
                    }
                    const list = this._readStandaloneEvents();
                    const idx = list.findIndex(e => e.id === entry.id);
                    if (idx !== -1) list[idx] = entry; else list.push(entry);
                    localStorage.setItem(this._calendarKey(), JSON.stringify(list));
                }

                async _removeStandaloneEvent(id) {
                    if (!id) return;
                    if (this.mode === 'cloud' && this.userId) {
                        this.calendarCache = this.calendarCache.filter(e => e.id !== id);
                        await db.collection('users').doc(this.userId).collection('calendar').doc(id).delete();
                        return;
                    }
                    const filtered = this._readStandaloneEvents().filter(e => e.id !== id);
                    localStorage.setItem(this._calendarKey(), JSON.stringify(filtered));
                }

                async saveCalendarEntry({ id = null, sermonId = '', date, time = '', location, notes = '' }) {
                    const cleanDate = (date || '').trim();
                    const cleanTime = (time || '').trim();
                    const cleanLocation = (location || '').trim();
                    const cleanNotes = (notes || '').trim().slice(0, 180);
                    const nowIsoDate = getLocalIsoDate();

                    // Se estiver editando um log já existente dentro de um sermão
                    if (id && id.startsWith('sermon-log:')) {
                        const parts = id.split(':');
                        const origSermonId = parts[1];
                        const origLogId = parts.slice(2).join(':');
                        const origSermon = this.getById(origSermonId);

                        if (origSermon) {
                            const remainingLogs = (origSermon.preachingHistory || []).filter(l => l.id !== origLogId);
                            const updatedHistory = [...remainingLogs, {
                                id: origLogId,
                                date: cleanDate,
                                time: cleanTime,
                                location: cleanLocation,
                                notes: cleanNotes
                            }].sort((a, b) => new Date(b.date) - new Date(a.date));

                            if (this.mode === 'cloud' && this.userId) {
                                await db.collection('users').doc(this.userId).collection('sermons').doc(origSermonId).update({
                                    preachingHistory: updatedHistory,
                                    updatedAt: new Date().toISOString()
                                });
                            } else {
                                const list = this._readLocal();
                                const idx = list.findIndex(s => s.id === origSermonId);
                                if (idx !== -1) {
                                    list[idx].preachingHistory = updatedHistory;
                                    list[idx].updatedAt = new Date().toISOString();
                                    this._writeLocal(list);
                                }
                            }
                            return;
                        }
                    }

                    // Se um esboço foi selecionado e a data não é futura, registra também no histórico do sermão
                    if (sermonId && cleanDate <= nowIsoDate) {
                        const targetSermon = this.getById(sermonId);
                        if (targetSermon) {
                            await this.addPreachingLog(sermonId, {
                                date: cleanDate,
                                time: cleanTime,
                                location: cleanLocation,
                                notes: cleanNotes
                            });
                            if (id && !id.startsWith('sermon-log:')) {
                                await this._removeStandaloneEvent(id);
                            }
                            return;
                        }
                    }

                    // Caso contrário (agenda futura ou sem esboço vinculado), salva na agenda do calendário
                    const entry = {
                        id: id || ('cal-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6)),
                        sermonId: sermonId || '',
                        date: cleanDate,
                        time: cleanTime,
                        location: cleanLocation,
                        notes: cleanNotes
                    };
                    await this._upsertStandaloneEvent(entry);
                }

                async deleteCalendarEntry(eventId) {
                    if (!eventId) return;
                    if (eventId.startsWith('sermon-log:')) {
                        const parts = eventId.split(':');
                        const sermonId = parts[1];
                        const logId = parts.slice(2).join(':');
                        await this.deletePreachingLog(sermonId, logId);
                        return;
                    }
                    await this._removeStandaloneEvent(eventId);
                }

                /**
                 * Converte agendamentos vencidos em pregações realizadas.
                 * Todo evento avulso vinculado a um esboço, com data de hoje ou anterior,
                 * vira um registro no histórico do sermão (data, hora, local, notas)
                 * e o sermão passa a "Pregado". O evento avulso é removido em seguida.
                 * Retorna quantos agendamentos foram convertidos.
                 */
                async reconcileScheduledPreachings() {
                    if (this._reconciling) return 0;
                    this._reconciling = true;
                    let converted = 0;
                    try {
                        const today = getLocalIsoDate();
                        const due = this._readStandaloneEvents()
                            .filter(ev => ev.sermonId && ev.date && ev.date <= today && this.getById(ev.sermonId))
                            .sort((a, b) => (a.date + (a.time || '')).localeCompare(b.date + (b.time || '')));

                        for (const ev of due) {
                            try {
                                const updated = await this.addPreachingLog(ev.sermonId, {
                                    id: `log-from-${ev.id}`,
                                    date: ev.date,
                                    time: ev.time || '',
                                    location: ev.location || '',
                                    notes: ev.notes || ''
                                });
                                if (!updated) continue;

                                // No modo nuvem o cache só atualiza no próximo snapshot;
                                // atualiza já para que o próximo log do mesmo sermão parta do histórico correto.
                                if (this.mode === 'cloud') {
                                    const idx = this.sermonsCache.findIndex(x => x.id === ev.sermonId);
                                    if (idx !== -1) this.sermonsCache[idx] = updated;
                                }

                                await this._removeStandaloneEvent(ev.id);
                                converted++;
                            } catch (err) {
                                console.error('Erro ao converter agendamento em pregação:', ev, err);
                            }
                        }
                    } finally {
                        this._reconciling = false;
                    }
                    return converted;
                }

                async importBatch(sermonsArray) {
                    if (!Array.isArray(sermonsArray)) {
                        throw new Error('Dados inválidos para migração.');
                    }
                    const now = new Date().toISOString();

                    if (this.mode === 'cloud' && this.userId) {
                        const batch = db.batch();
                        const sermonsRef = db.collection('users').doc(this.userId).collection('sermons');

                        sermonsArray.forEach((item) => {
                            const docRef = sermonsRef.doc();
                            const { id, ...clean } = item;
                            batch.set(docRef, {
                                title: clean.title || 'Sem Título',
                                scripture: clean.scripture || '',
                                series: clean.series || '',
                                tags: Array.isArray(clean.tags) ? clean.tags : [],
                                status: clean.status || 'Rascunho',
                                driveUrl: clean.driveUrl || '',
                                driveFileId: clean.driveFileId || '',
                                driveFolderId: clean.driveFolderId || '',
                                originalFileName: clean.originalFileName || '',
                                originalMimeType: clean.originalMimeType || '',
                                originalExtension: clean.originalExtension || '',
                                readerRequired: Boolean(clean.readerRequired),
                                editableFileId: clean.editableFileId || '',
                                editableDriveUrl: clean.editableDriveUrl || '',
                                editableFileName: clean.editableFileName || '',
                                editableStale: Boolean(clean.editableStale),
                                editableCreatedAt: clean.editableCreatedAt || '',
                                summary: clean.summary || '',
                                preachingHistory: Array.isArray(clean.preachingHistory) ? clean.preachingHistory : [],
                                createdAt: clean.createdAt || now,
                                updatedAt: now
                            });
                        });

                        await batch.commit();
                        return;
                    }

                    this._writeLocal(sermonsArray);
                }
            }

            class HomiliaShelfApp {
                constructor() {
                    this.repo = new SermonRepository();
                    this.state = {
                        authMode: 'checking',
                        currentUser: null,
                        viewMode: 'shelf',
                        searchQuery: '',
                        statusFilter: 'ALL',
                        themeFilter: 'ALL',
                        activeSermonId: null,
                        isLoadingCloud: false,
                        sortField: 'updatedAt',
                        sortDir: 'desc',
                        listThemeFilters: [],
                        listStatusFilter: 'ALL',
                        theme: localStorage.getItem('estante_theme_v1') || 'parchment',
                        splashDone: false,
                        authResolved: false,
                        calendarMonth: new Date().getMonth(),
                        calendarYear: new Date().getFullYear(),
                        selectedCalendarDate: getLocalIsoDate()
                    };

                    this.pendingUploadFile = null;
                    this.pendingUploadText = '';
                    this.pendingLinkedDriveDocument = null;
                    this.pendingDocumentMode = 'read-only';
                    this.pendingOriginalUpdate = null;
                    this._activeBusyOperations = new Map();
                    this._busyOperationSequence = 0;
                    this.linkedDriveFileMeta = null;
                    this.driveTokenMemory = {
                        accessToken: null,
                        expiresAt: 0
                    };
                    this.pickerApiLoaded = false;

                    this.spineColors = [
                        { bg: 'bg-amber-800', border: 'border-amber-900', badge: 'bg-amber-100 text-amber-900' },
                        { bg: 'bg-emerald-800', border: 'border-emerald-900', badge: 'bg-emerald-100 text-emerald-900' },
                        { bg: 'bg-indigo-800', border: 'border-indigo-900', badge: 'bg-indigo-100 text-indigo-900' },
                        { bg: 'bg-rose-800', border: 'border-rose-900', badge: 'bg-rose-100 text-rose-900' },
                        { bg: 'bg-teal-800', border: 'border-teal-900', badge: 'bg-teal-100 text-teal-900' },
                        { bg: 'bg-stone-700', border: 'border-stone-800', badge: 'bg-stone-200 text-stone-900' },
                        { bg: 'bg-orange-800', border: 'border-orange-900', badge: 'bg-orange-100 text-orange-900' },
                        { bg: 'bg-sky-700', border: 'border-sky-900', badge: 'bg-sky-100 text-sky-900' },
                        { bg: 'bg-violet-800', border: 'border-violet-900', badge: 'bg-violet-100 text-violet-900' },
                        { bg: 'bg-fuchsia-800', border: 'border-fuchsia-900', badge: 'bg-fuchsia-100 text-fuchsia-900' },
                        { bg: 'bg-lime-700', border: 'border-lime-900', badge: 'bg-lime-100 text-lime-900' },
                        { bg: 'bg-red-700', border: 'border-red-900', badge: 'bg-red-100 text-red-900' },
                    ];

                    this.repo.setListeners({
                        onChange: () => {
                            this.state.isLoadingCloud = false;
                            document.getElementById('firestoreRulesBanner').classList.add('hidden');
                            this.renderAll();
                            this.reconcileCalendar();

                            if (this.state.activeSermonId) {
                                const updated = this.repo.getById(this.state.activeSermonId);
                                if (updated) {
                                    this.renderPreachingHistory(updated);
                                } else {
                                    this.closeDetailModal();
                                }
                            }
                        },
                        onPermissionError: () => {
                            this.state.isLoadingCloud = false;
                            document.getElementById('firestoreRulesBanner').classList.remove('hidden');
                            this.renderAll();
                        }
                    });

                    this._applyTheme(this.state.theme, false);
                    this._startSplashTimer();
                    this._initAuth();
                    this._refreshApiKeyUI();
                    this._startCalendarWatcher();
                }

                /* =============================================================
                   RECONCILIAÇÃO AGENDA -> HISTÓRICO
                ============================================================= */
                async reconcileCalendar() {
                    try {
                        const count = await this.repo.reconcileScheduledPreachings();
                        if (count > 0) {
                            this.renderAll();
                            this.showToast(count === 1
                                ? '1 pregação agendada foi registrada como "Pregado".'
                                : `${count} pregações agendadas foram registradas como "Pregado".`);
                        }
                    } catch (err) {
                        console.error('Erro na reconciliação da agenda:', err);
                    }
                }

                _startCalendarWatcher() {
                    // Cobre o app aberto na virada do dia e o retorno de uma aba/app em segundo plano
                    setInterval(() => this.reconcileCalendar(), 60 * 1000);
                    document.addEventListener('visibilitychange', () => {
                        if (document.visibilityState === 'visible') this.reconcileCalendar();
                    });
                }

                /* =============================================================
                   TELA DE ABERTURA (SPLASH) & TEMAS DE CORES
                ============================================================= */
                _startSplashTimer() {
                    setTimeout(() => {
                        this.state.splashDone = true;
                        this._maybeDismissSplash();
                    }, 1050);
                }

                _maybeDismissSplash() {
                    if (!this.state.splashDone || !this.state.authResolved) return;

                    if (this.state.authMode === 'unauthenticated') {
                        this._showAuthScreen();
                    } else {
                        this._hideAuthScreen();
                    }

                    const splash = document.getElementById('splashScreen');
                    if (splash && !splash.classList.contains('splash-hidden')) {
                        splash.classList.add('splash-hidden');
                        setTimeout(() => splash.remove(), 500);
                    }
                }

                cycleTheme() {
                    const order = ['parchment', 'light', 'dark'];
                    const nextIdx = (order.indexOf(this.state.theme) + 1) % order.length;
                    this._applyTheme(order[nextIdx], true);
                }

                _applyTheme(themeName, notify = false) {
                    const validThemes = ['parchment', 'light', 'dark'];
                    const target = validThemes.includes(themeName) ? themeName : 'parchment';
                    this.state.theme = target;
                    document.documentElement.setAttribute('data-theme', target);
                    localStorage.setItem('estante_theme_v1', target);

                    const metaTheme = document.querySelector('meta[name="theme-color"]');
                    const btn = document.getElementById('themeToggleBtn');
                    const icon = document.getElementById('themeToggleIcon');

                    const meta = {
                        parchment: { color: '#6F4E2E', icon: 'fa-solid fa-swatchbook text-sm', label: 'Tema Pergaminho (clique para Claro)' },
                        light: { color: '#4338CA', icon: 'fa-solid fa-sun text-sm', label: 'Tema Claro Vivo (clique para Escuro)' },
                        dark: { color: '#09090B', icon: 'fa-solid fa-moon text-sm', label: 'Tema Escuro (clique para Pergaminho)' }
                    }[target];

                    if (metaTheme) metaTheme.setAttribute('content', meta.color);
                    if (icon) icon.className = meta.icon;
                    if (btn) btn.title = meta.label;

                    if (notify) {
                        const names = { parchment: 'Pergaminho', light: 'Claro Vivo', dark: 'Escuro' };
                        this.showToast(`Tema alterado para: ${names[target]}`);
                    }
                }

                /* =============================================================
                   AUTENTICAÇÃO GOOGLE (FIREBASE AUTH)
                ============================================================= */
                _initAuth() {
                    auth.onAuthStateChanged((user) => {
                        this.state.authResolved = true;
                        if (user) {
                            this.state.authMode = 'cloud';
                            this.state.currentUser = user;
                            this.state.isLoadingCloud = true;

                            if (this.state.splashDone) {
                                this._hideAuthScreen();
                            }
                            this._renderHeaderUser();
                            this.repo.connectCloud(user.uid);
                            this._checkMigrationBanner(user.uid);
                            this.renderAll();
                        } else if (this.state.authMode !== 'local') {
                            this.state.authMode = 'unauthenticated';
                            this.state.currentUser = null;
                            this.driveTokenMemory = { accessToken: null, expiresAt: 0 };
                            this.repo.disconnectCloud();
                            if (this.state.splashDone) {
                                this._showAuthScreen();
                            }
                        }
                        this._maybeDismissSplash();
                    });
                }

                async signInWithGoogle() {
                    const btn = document.getElementById('googleLoginBtn');
                    const btnText = document.getElementById('googleLoginBtnText');
                    const errorBox = document.getElementById('authErrorBox');

                    errorBox.classList.add('hidden');
                    btn.disabled = true;
                    btnText.textContent = 'Abrindo login do Google...';

                    try {
                        await auth.signInWithPopup(googleProvider);
                        this.showToast('Bem-vindo! Sua estante está sincronizada.');
                    } catch (error) {
                        console.error('Erro no signInWithPopup:', error);
                        this._showFriendlyAuthError(error);
                    } finally {
                        btn.disabled = false;
                        btnText.textContent = 'Entrar com Google';
                    }
                }

                _showFriendlyAuthError(error) {
                    const errorBox = document.getElementById('authErrorBox');
                    const titleEl = document.getElementById('authErrorTitle');
                    const msgEl = document.getElementById('authErrorMessage');
                    const domainBox = document.getElementById('authErrorDomainBox');
                    const domainCode = document.getElementById('authCurrentDomainCode');
                    const currentDomain = window.location.hostname || window.location.host || 'localhost';

                    domainBox.classList.add('hidden');

                    if (error.code === 'auth/unauthorized-domain') {
                        titleEl.textContent = 'Domínio não autorizado no Firebase Authentication';
                        msgEl.innerHTML = `O domínio <strong>${currentDomain}</strong> ainda não consta na lista de domínios permitidos. Vá em <strong>Firebase Console &gt; Authentication &gt; Settings &gt; Authorized domains</strong>, clique em <em>Adicionar domínio</em> e inclua o domínio abaixo:`;
                        domainCode.textContent = currentDomain;
                        domainBox.classList.remove('hidden');
                    } else if (error.code === 'auth/popup-blocked') {
                        titleEl.textContent = 'Pop-up bloqueado pelo navegador';
                        msgEl.textContent = `O navegador bloqueou a janela do Google para ${currentDomain}. Permita pop-ups nas configurações do site e clique em "Entrar com Google" novamente.`;
                    } else if (error.code === 'auth/popup-closed-by-user') {
                        titleEl.textContent = 'Janela fechada antes de concluir';
                        msgEl.textContent = 'A janela de login do Google foi fechada antes da conclusão. Tente novamente.';
                    } else if (error.code === 'auth/operation-not-allowed') {
                        titleEl.textContent = 'Login com Google não ativado no Firebase';
                        msgEl.textContent = 'Ative o provedor Google em Firebase Console > Authentication > Sign-in method.';
                    } else {
                        titleEl.textContent = 'Erro ao entrar com Google';
                        msgEl.textContent = error.message || 'Não foi possível autenticar sua conta Google.';
                    }

                    errorBox.classList.remove('hidden');
                }

                copyCurrentDomain() {
                    const domain = window.location.hostname || window.location.host || '';
                    if (!domain) return;
                    const temp = document.createElement('textarea');
                    temp.value = domain;
                    document.body.appendChild(temp);
                    temp.select();
                    document.execCommand('copy');
                    document.body.removeChild(temp);
                    this.showToast(`Domínio "${domain}" copiado!`);
                }

                enterLocalMode() {
                    this.state.authMode = 'local';
                    this.state.currentUser = null;
                    this._hideAuthScreen();
                    this._renderHeaderUser();
                    document.getElementById('migrationBanner').classList.add('hidden');
                    document.getElementById('firestoreRulesBanner').classList.add('hidden');
                    this.repo.connectLocal();
                    this.showToast('Modo Local ativado neste navegador.');
                }

                async signOutUser() {
                    this.driveTokenMemory = { accessToken: null, expiresAt: 0 };

                    if (this.state.authMode === 'local') {
                        this.state.authMode = 'unauthenticated';
                        this._showAuthScreen();
                        return;
                    }

                    try {
                        this.closeDetailModal();
                        this.closeFormModal();
                        this.closeNewSermonChoiceModal();
                        await auth.signOut();
                        this.showToast('Sessão encerrada.');
                    } catch (error) {
                        console.error('Erro ao sair:', error);
                        this.showToast('Erro ao sair da conta.', 'error');
                    }
                }

                _showAuthScreen() {
                    const el = document.getElementById('authScreen');
                    el.classList.remove('hidden');
                    el.classList.add('flex');
                }

                _hideAuthScreen() {
                    const el = document.getElementById('authScreen');
                    el.classList.add('hidden');
                    el.classList.remove('flex');
                }

                _renderHeaderUser() {
                    const badge = document.getElementById('syncStatusBadge');
                    const bar = document.getElementById('userProfileBar');

                    if (this.state.authMode === 'cloud' && this.state.currentUser) {
                        this._notifyPendingDocumentRecovery();
                        const user = this.state.currentUser;
                        const fullName = user.displayName || user.email || 'Pregador';
                        const firstName = fullName.split(' ')[0];
                        const initials = fullName
                            .split(' ')
                            .slice(0, 2)
                            .map(p => p[0])
                            .join('')
                            .toUpperCase();

                        badge.className = 'text-[11px] font-medium px-2.5 py-0.5 rounded-full bg-emerald-100 text-emerald-800 border border-emerald-200 inline-flex items-center gap-1.5';
                        badge.innerHTML = `<i class="fa-solid fa-cloud text-[10px]"></i><span>Sync Automático</span>`;

                        const photoHtml = user.photoURL
                            ? `<img src="${this.escapeHtml(user.photoURL)}" alt="${this.escapeHtml(fullName)}" onerror="this.style.display='none'; this.nextElementSibling.style.display='flex';" class="w-7 h-7 rounded-full object-cover border border-parchment-300">
                               <div style="display:none" class="w-7 h-7 rounded-full bg-wood-700 text-white text-[11px] font-bold items-center justify-center">${initials}</div>`
                            : `<div class="w-7 h-7 rounded-full bg-wood-700 text-white text-[11px] font-bold flex items-center justify-center">${initials}</div>`;

                        bar.innerHTML = `
                            ${photoHtml}
                            <span class="text-xs font-semibold text-parchment-900 max-w-[120px] truncate" title="${this.escapeHtml(fullName)}">
                                ${this.escapeHtml(firstName)}
                            </span>
                            <div class="w-px h-4 bg-parchment-300 mx-0.5"></div>
                            <button type="button" onclick="app.signOutUser()" title="Sair da conta"
                                class="text-xs font-medium text-parchment-800/75 hover:text-rose-700 px-1.5 py-0.5 rounded transition flex items-center gap-1 cursor-pointer">
                                <i class="fa-solid fa-right-from-bracket text-[11px]"></i>
                                <span>Sair</span>
                            </button>
                        `;
                    } else {
                        badge.className = 'text-[11px] font-medium px-2.5 py-0.5 rounded-full bg-amber-100 text-amber-800 border border-amber-200 inline-flex items-center gap-1.5';
                        badge.innerHTML = `<i class="fa-solid fa-hard-drive text-[10px]"></i><span>Modo Local</span>`;

                        bar.innerHTML = `
                            <button type="button" onclick="app.signOutUser()"
                                class="text-xs font-semibold text-wood-800 hover:text-wood-900 px-2 py-0.5 rounded transition flex items-center gap-1.5 cursor-pointer">
                                <i class="fa-brands fa-google text-xs"></i>
                                <span>Entrar com Google</span>
                            </button>
                        `;
                    }
                }

                /* =============================================================
                   GOOGLE IDENTITY SERVICES (TOKEN EM MEMÓRIA) + DRIVE + PICKER
                ============================================================= */
                // Toda chamada externa tem prazo máximo: nenhuma integração pode prender a interface indefinidamente.
                async _fetchWithTimeout(url, options = {}, timeoutMs = 45000) {
                    const controller = new AbortController();
                    const externalSignal = options.signal;
                    let timedOut = false;
                    let timerFinished = false;
                    let timeoutId;
                    const clearTimer = () => { if (!timerFinished) { timerFinished = true; clearTimeout(timeoutId); } };
                    const onExternalAbort = () => controller.abort(externalSignal.reason);
                    if (externalSignal) {
                        if (externalSignal.aborted) controller.abort(externalSignal.reason);
                        else externalSignal.addEventListener('abort', onExternalAbort, { once: true });
                    }
                    timeoutId = setTimeout(() => {
                        timedOut = true;
                        controller.abort(new DOMException('Tempo limite excedido', 'TimeoutError'));
                    }, timeoutMs);
                    const timeoutError = () => new Error(`O serviço externo não concluiu a operação em ${Math.round(timeoutMs / 1000)} segundos. A espera foi interrompida. Confira o estado do arquivo no Drive antes de repetir a ação.`);
                    try {
                        const response = await fetch(url, { ...options, signal: controller.signal });
                        // O prazo permanece ativo até o corpo ser integralmente lido (json/text/blob etc.).
                        const bodyMethods = ['json', 'text', 'blob', 'arrayBuffer', 'formData'];
                        for (const method of bodyMethods) {
                            const original = response[method]?.bind(response);
                            if (!original) continue;
                            response[method] = async (...args) => {
                                try {
                                    const result = await original(...args);
                                    clearTimer();
                                    return result;
                                } catch (error) {
                                    clearTimer();
                                    if (timedOut) throw timeoutError();
                                    throw error;
                                }
                            };
                        }
                        if (!response.body || response.status === 204 || options.method?.toUpperCase() === 'HEAD') clearTimer();
                        return response;
                    } catch (error) {
                        clearTimer();
                        if (timedOut) throw timeoutError();
                        if (externalSignal?.aborted) throw new Error('Operação cancelada.');
                        throw error;
                    } finally {
                        externalSignal?.removeEventListener('abort', onExternalAbort);
                        // Se o consumidor não ler o corpo, o temporizador ainda abortará a requisição.
                    }
                }

                async requestDriveAccessToken() {
                    const now = Date.now();
                    if (this.driveTokenMemory.accessToken && now < this.driveTokenMemory.expiresAt - 60000) {
                        return this.driveTokenMemory.accessToken;
                    }

                    if (!window.google || !window.google.accounts || !window.google.accounts.oauth2) {
                        throw new Error('Google Identity Services ainda não carregou. Recarregue a página e tente novamente.');
                    }

                    const loginHint = this.state.currentUser?.email || '';

                    return new Promise((resolve, reject) => {
                        let settled = false;
                        const tokenTimeout = setTimeout(() => {
                            if (settled) return;
                            settled = true;
                            reject(new Error('A autorização do Google não foi concluída. Verifique se a janela de autorização foi bloqueada e tente novamente.'));
                        }, 45000);
                        const finish = (fn, value) => {
                            if (settled) return;
                            settled = true;
                            clearTimeout(tokenTimeout);
                            fn(value);
                        };
                        const tokenClient = window.google.accounts.oauth2.initTokenClient({
                            client_id: DRIVE_CONFIG.clientId,
                            scope: DRIVE_CONFIG.scope,
                            hint: loginHint,
                            callback: (response) => {
                                if (response && response.error) {
                                    finish(reject, new Error(response.error_description || response.error));
                                    return;
                                }
                                if (!response || !response.access_token) {
                                    finish(reject, new Error('Token do Google Drive não retornado.'));
                                    return;
                                }
                                const expiresInSec = Number(response.expires_in || 3600);
                                this.driveTokenMemory = {
                                    accessToken: response.access_token,
                                    expiresAt: Date.now() + expiresInSec * 1000
                                };
                                finish(resolve, response.access_token);
                            }
                        });

                        try {
                            tokenClient.requestAccessToken({ prompt: this.driveTokenMemory.accessToken ? '' : 'consent' });
                        } catch (error) {
                            finish(reject, new Error(`Não foi possível iniciar a autorização do Google: ${error.message || error}`));
                        }
                    });
                }

                async _ensurePickerApiLoaded() {
                    if (this.pickerApiLoaded && window.google && window.google.picker) {
                        return;
                    }
                    if (!window.gapi) {
                        throw new Error('API do Google (gapi) não carregou ainda.');
                    }

                    await new Promise((resolve, reject) => {
                        let settled = false;
                        const timeoutId = setTimeout(() => {
                            if (settled) return;
                            settled = true;
                            reject(new Error('O Google Picker demorou para responder. Tente novamente.'));
                        }, 20000);
                        window.gapi.load('picker', {
                            callback: () => {
                                if (settled) return;
                                settled = true;
                                clearTimeout(timeoutId);
                                this.pickerApiLoaded = true;
                                resolve();
                            },
                            onerror: () => {
                                if (settled) return;
                                settled = true;
                                clearTimeout(timeoutId);
                                reject(new Error('Falha ao carregar Google Picker API.'));
                            }
                        });
                    });
                }

                async _getOrCreatePreacherFolder(accessToken) {
                    if (this.repo.mode === 'cloud' && this.repo.userId) {
                        const savedFolderId = await this.repo.getDriveFolderId();
                        if (savedFolderId) {
                            const checkRes = await this._fetchWithTimeout(
                                `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(savedFolderId)}?fields=id,trashed`,
                                { headers: { Authorization: `Bearer ${accessToken}` } }
                            );
                            if (checkRes.ok) {
                                const checkData = await checkRes.json();
                                if (!checkData.trashed && checkData.id) {
                                    return checkData.id;
                                }
                            }
                        }
                    }

                    // Sem id salvo (ex.: modo local): procura uma pasta já criada pelo app antes de criar outra
                    try {
                        const q = `name='${DRIVE_CONFIG.folderName}' and mimeType='application/vnd.google-apps.folder' and trashed=false`;
                        const findRes = await this._fetchWithTimeout(
                            `https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(q)}&fields=files(id)&pageSize=1`,
                            { headers: { Authorization: `Bearer ${accessToken}` } }
                        );
                        if (findRes.ok) {
                            const found = await findRes.json();
                            if (found.files && found.files.length > 0) {
                                if (this.repo.mode === 'cloud' && this.repo.userId) {
                                    await this.repo.saveDriveFolderId(found.files[0].id);
                                }
                                return found.files[0].id;
                            }
                        }
                    } catch (err) {
                        console.error('Não foi possível confirmar se a pasta da Estante já existe no Drive:', err);
                        throw new Error('Não foi possível verificar a pasta da Estante no Google Drive. Para evitar criar pastas duplicadas, a operação foi interrompida. Tente novamente em instantes.');
                    }

                    const createFolderRes = await this._fetchWithTimeout('https://www.googleapis.com/drive/v3/files?fields=id,name', {
                        method: 'POST',
                        headers: {
                            Authorization: `Bearer ${accessToken}`,
                            'Content-Type': 'application/json'
                        },
                        body: JSON.stringify({
                            name: DRIVE_CONFIG.folderName,
                            mimeType: 'application/vnd.google-apps.folder'
                        })
                    });

                    if (!createFolderRes.ok) {
                        const errText = await createFolderRes.text();
                        throw new Error(`Não foi possível criar a pasta no Drive (${createFolderRes.status}): ${errText}`);
                    }

                    const folderData = await createFolderRes.json();
                    if (this.repo.mode === 'cloud' && this.repo.userId) {
                        await this.repo.saveDriveFolderId(folderData.id);
                    }
                    return folderData.id;
                }

                async createNewSermonDocAndCard() {
                    const titleInput = document.getElementById('quickNewDocTitleInput');
                    const docTitle = (titleInput.value || '').trim() || `Sermão — ${new Date().toLocaleDateString('pt-BR')}`;
                    const btn = document.getElementById('createDocAndCardBtn');

                    btn.disabled = true;
                    const originalHtml = btn.innerHTML;
                    btn.innerHTML = `<i class="fa-solid fa-circle-notch fa-spin"></i><span>Criando...</span>`;

                    try {
                        const accessToken = await this.requestDriveAccessToken();
                        const folderId = await this._getOrCreatePreacherFolder(accessToken);

                        const createDocRes = await this._fetchWithTimeout('https://www.googleapis.com/drive/v3/files?fields=id,name,webViewLink', {
                            method: 'POST',
                            headers: {
                                Authorization: `Bearer ${accessToken}`,
                                'Content-Type': 'application/json'
                            },
                            body: JSON.stringify({
                                name: docTitle,
                                mimeType: 'application/vnd.google-apps.document',
                                parents: [folderId]
                            })
                        });

                        if (!createDocRes.ok) {
                            const errText = await createDocRes.text();
                            throw new Error(`Falha ao criar documento no Drive (${createDocRes.status}): ${errText}`);
                        }

                        const docFile = await createDocRes.json();
                        const webViewLink = docFile.webViewLink || `https://docs.google.com/document/d/${docFile.id}/edit`;

                        const createdSermonId = await this.repo.save({
                            title: docTitle,
                            scripture: '',
                            series: '',
                            tags: [],
                            status: 'Rascunho',
                            driveUrl: webViewLink,
                            driveFileId: docFile.id,
                            driveFolderId: folderId,
                            summary: ''
                        });

                        titleInput.value = '';
                        this.closeNewSermonChoiceModal();
                        this.renderAll();

                        window.open(webViewLink, '_blank', 'noopener,noreferrer');
                        this.showToast('Documento criado no Drive e card adicionado à estante!');

                        if (createdSermonId) {
                            this.openFormModal(createdSermonId);
                        }
                    } catch (error) {
                        console.error('Erro ao criar novo sermão no Drive:', error);
                        if (error.message && error.message.toLowerCase().includes('permission')) {
                            document.getElementById('firestoreRulesBanner').classList.remove('hidden');
                        }
                        this.showToast(error.message || 'Não foi possível criar o documento no Drive.', 'error');
                    } finally {
                        btn.disabled = false;
                        btn.innerHTML = originalHtml;
                    }
                }

                async openDrivePicker() {
                    const btn = document.getElementById('pickDriveFileBtn');
                    const html = document.documentElement;
                    const previousScrollY = window.scrollY;
                    btn.disabled = true;

                    // Evita que o foco interno do Picker faça a página de fundo rolar.
                    const lockPageScroll = () => {
                        html.classList.add('picker-open');
                        window.scrollTo(0, previousScrollY);
                    };
                    const unlockPageScroll = () => {
                        html.classList.remove('picker-open');
                        window.scrollTo(0, previousScrollY);
                    };

                    try {
                        const accessToken = await this.requestDriveAccessToken();
                        await this._ensurePickerApiLoaded();

                        const picker = new window.google.picker.PickerBuilder()
                            .setAppId(DRIVE_CONFIG.appId)
                            .setDeveloperKey(DRIVE_CONFIG.pickerApiKey)
                            .setOAuthToken(accessToken)
                            .setOrigin(window.location.origin)
                            .addView(new window.google.picker.DocsView().setIncludeFolders(true))
                            .setSize(Math.min(1051, Math.round(window.innerWidth * 0.95)), Math.min(650, Math.round(window.innerHeight * 0.9)))
                            .setCallback(async (data) => {
                                if (data.action === window.google.picker.Action.PICKED && data.docs && data.docs.length > 0) {
                                    unlockPageScroll();
                                    const picked = data.docs[0];
                                    const url = picked.url || `https://drive.google.com/file/d/${picked.id}/view`;
                                    document.getElementById('driveUrlInput').value = url;
                                    document.getElementById('driveFileIdInput').value = picked.id || '';

                                    const titleField = document.getElementById('titleInput');
                                    if (!titleField.value.trim() && picked.name) {
                                        titleField.value = picked.name.replace(/\.(docx|doc|txt|md|pdf)$/i, '');
                                    }

                                    this.showToast(`Arquivo "${picked.name}" vinculado! Lendo conteúdo para a IA...`);
                                    await this.fetchTextFromDriveLink(true, picked.id, accessToken);
                                } else if (
                                    data.action === window.google.picker.Action.CANCEL ||
                                    data.action === window.google.picker.Action.CLOSE
                                ) {
                                    unlockPageScroll();
                                }
                            })
                            .build();

                        lockPageScroll();
                        picker.setVisible(true);
                        // Reforça a posição de rolagem após o Picker montar sua janela.
                        requestAnimationFrame(() => window.scrollTo(0, previousScrollY));
                    } catch (error) {
                        unlockPageScroll();
                        console.error('Erro ao abrir Google Picker:', error);
                        this.showToast(error.message || 'Não foi possível abrir o seletor do Google Drive.', 'error');
                    } finally {
                        btn.disabled = false;
                    }
                }

                _extractDriveFileId(urlOrId) {
                    if (!urlOrId) return '';
                    const trimmed = urlOrId.trim();
                    if (/^[a-zA-Z0-9_-]{20,}$/.test(trimmed)) return trimmed;

                    const patterns = [
                        /\/document\/d\/([a-zA-Z0-9_-]+)/,
                        /\/file\/d\/([a-zA-Z0-9_-]+)/,
                        /[?&]id=([a-zA-Z0-9_-]+)/
                    ];
                    for (const regex of patterns) {
                        const match = trimmed.match(regex);
                        if (match && match[1]) return match[1];
                    }
                    return '';
                }

                handleDriveUrlManualInput() {
                    const url = document.getElementById('driveUrlInput').value.trim();
                    this.linkedDriveFileMeta = null;
                    const extractedId = this._extractDriveFileId(url);
                    // Evita reutilizar o ID de um documento anterior quando o link é trocado.
                    document.getElementById('driveFileIdInput').value = extractedId || '';
                }

                async fetchTextFromDriveLink(autoAnalyze = true, explicitFileId = null, existingToken = null) {
                    return this._withBusyOperation('drive-read-link', 'Lendo documento do Google Drive...', () => this._fetchTextFromDriveLinkInternal(autoAnalyze, explicitFileId, existingToken));
                }

                async _fetchTextFromDriveLinkInternal(autoAnalyze = true, explicitFileId = null, existingToken = null) {
                    const urlVal = document.getElementById('driveUrlInput').value.trim();
                    const fileId = explicitFileId || this._extractDriveFileId(urlVal) || document.getElementById('driveFileIdInput').value.trim();

                    if (!fileId) {
                        this.showToast('Cole um link válido de um arquivo do Google Drive antes de solicitar a leitura.', 'error');
                        return;
                    }

                    const buttons = [document.getElementById('fetchDriveTextBtn'), document.getElementById('readLinkedDriveDocBtn')].filter(Boolean);
                    const originalHtml = buttons.map(button => button.innerHTML);
                    buttons.forEach(button => {
                        button.disabled = true;
                        button.innerHTML = `<i class="fa-solid fa-circle-notch fa-spin"></i><span>Lendo documento...</span>`;
                    });
                    this._setBusy('Acessando o Google Drive, lendo o documento e preparando a análise. Aguarde...');

                    try {
                        const accessToken = existingToken || await this.requestDriveAccessToken();
                        const headers = { Authorization: `Bearer ${accessToken}` };
                        const metaRes = await this._fetchWithTimeout(
                            `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?fields=id,name,mimeType`,
                            { headers }
                        );
                        if (!metaRes.ok) {
                            if (metaRes.status === 403 || metaRes.status === 404) {
                                throw new Error('Não foi possível acessar este documento. Verifique se o link está correto e se a conta Google conectada tem permissão para abrir o arquivo. Se necessário, compartilhe o documento com essa conta.');
                            }
                            if (metaRes.status === 401) {
                                throw new Error('A autorização do Google Drive expirou ou foi recusada. Tente novamente e autorize o acesso.');
                            }
                            throw new Error(`O Google Drive não conseguiu localizar o documento (erro ${metaRes.status}).`);
                        }
                        const meta = await metaRes.json();
                        const metaExt = (meta.name || '').split('.').pop().toLowerCase();
                        this.linkedDriveFileMeta = {
                            originalFileName: meta.name || '',
                            originalMimeType: meta.mimeType || '',
                            originalExtension: metaExt,
                            readerRequired: ['rtf', 'odt', 'txt', 'md', 'pages'].includes(metaExt)
                        };

                        const isNativeEditable = meta.mimeType === 'application/vnd.google-apps.document' || metaExt === 'docx';
                        let extractedText = '';
                        let extractionWarning = '';

                        if (meta.mimeType === 'application/vnd.google-apps.document') {
                            const exportRes = await this._fetchWithTimeout(
                                `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}/export?mimeType=text/plain`,
                                { headers }
                            );
                            if (!exportRes.ok) {
                                throw new Error(exportRes.status === 403 || exportRes.status === 404
                                    ? 'O documento foi localizado, mas o Google não permitiu ler seu conteúdo. Confira as permissões de compartilhamento.'
                                    : `Não foi possível exportar o texto do Google Docs (erro ${exportRes.status}).`);
                            }
                            extractedText = await exportRes.text();
                        } else {
                            // Para formatos não nativos, falha na extração não deve impedir
                            // que o usuário preserve/vincule o original e escolha somente leitura.
                            try {
                                const mediaRes = await this._fetchWithTimeout(
                                    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?alt=media`,
                                    { headers }
                                );
                                if (!mediaRes.ok) {
                                    throw new Error(mediaRes.status === 403 || mediaRes.status === 404
                                        ? 'O conteúdo não pôde ser baixado pela conta conectada.'
                                        : `Falha ao baixar o documento do Drive (erro ${mediaRes.status}).`);
                                }
                                const driveExt = metaExt;
                                if (['docx', 'pdf', 'rtf', 'odt', 'pages'].includes(driveExt)) {
                                    const blob = await mediaRes.blob();
                                    extractedText = await this._extractTextFromFile(new File([blob], meta.name || `arquivo.${driveExt}`));
                                } else if (['txt', 'md', 'text'].includes(driveExt) || meta.mimeType?.startsWith('text/')) {
                                    extractedText = await mediaRes.text();
                                } else {
                                    throw new Error('Este formato ainda não possui extração automática de texto.');
                                }
                            } catch (readError) {
                                console.warn('Original do Drive acessível, mas não foi possível extrair seu texto:', readError);
                                extractionWarning = readError.message || 'Não foi possível extrair o texto deste arquivo.';
                                extractedText = '';
                            }
                        }

                        const cleanText = (extractedText || '').trim();
                        if (isNativeEditable && !cleanText) {
                            throw new Error('O arquivo foi acessado, mas não contém texto legível para análise.');
                        }
                        document.getElementById('aiRawSermonInput').value = cleanText;

                        if (!isNativeEditable) {
                            // O original já está no Drive. Abrimos a escolha mesmo se a extração
                            // falhar (ex.: PDF escaneado); nesse caso a opção DOCX fica desabilitada.
                            this.pendingLinkedDriveDocument = {
                                fileId,
                                name: meta.name || 'Documento do Google Drive',
                                mimeType: meta.mimeType || '',
                                extension: metaExt,
                                text: cleanText,
                                autoAnalyze: Boolean(autoAnalyze),
                                extractionWarning
                            };
                            this.pendingUploadFile = null;
                            this.pendingUploadText = cleanText;
                            this.pendingDocumentMode = 'read-only';
                            document.getElementById('documentModeFileName').textContent = `${meta.name || 'Documento'} · já armazenado no Google Drive`;
                            this._setPagesCompatibilityWarning(metaExt === 'pages');
                            const editableBtn = document.getElementById('documentModeEditableBtn');
                            editableBtn.disabled = !cleanText;
                            editableBtn.classList.toggle('opacity-40', !cleanText);
                            if (extractionWarning) {
                                this.showToast(`O original foi localizado, mas o texto não pôde ser extraído: ${extractionWarning} Você ainda pode mantê-lo somente para leitura.`, 'error');
                            }
                            const modeModal = document.getElementById('documentModeModal');
                            modeModal.classList.remove('hidden');
                            modeModal.classList.add('flex');
                        } else {
                            this.pendingLinkedDriveDocument = null;
                            if (autoAnalyze) {
                                // A análise é continuação da leitura do Drive, não uma nova
                                // operação concorrente. Mantém o mesmo overlay até terminar.
                                await this._analyzeSermonWithAIInternal(cleanText);
                            } else {
                                this.showToast(`Texto de "${meta.name}" carregado no Bibliotecário Digital!`);
                            }
                        }
                    } catch (error) {
                        console.error('Erro ao ler texto do Drive:', error);
                        this.showToast(error.message || 'Não foi possível acessar ou ler o documento do Google Drive.', 'error');
                    } finally {
                        this._setBusy(null);
                        buttons.forEach((button, index) => {
                            button.disabled = false;
                            button.innerHTML = originalHtml[index];
                        });
                    }
                }

                /* =============================================================
                   MIGRAÇÃO LOCAL (localStorage) -> CLOUD FIRESTORE
                ============================================================= */
                _checkMigrationBanner(uid) {
                    const banner = document.getElementById('migrationBanner');
                    const localSermons = this.repo.getLocalSermonsForMigration();
                    const flag = localStorage.getItem(`estante_migrated_${uid}`);

                    if (localSermons.length > 0 && !flag) {
                        document.getElementById('migrationBannerTitle').textContent =
                            localSermons.length === 1
                                ? 'Encontramos 1 sermão salvo localmente neste navegador!'
                                : `Encontramos ${localSermons.length} sermões salvos localmente neste navegador!`;
                        banner.classList.remove('hidden');
                    } else {
                        banner.classList.add('hidden');
                    }
                }

                dismissMigrationBanner() {
                    document.getElementById('migrationBanner').classList.add('hidden');
                    if (this.state.currentUser) {
                        localStorage.setItem(`estante_migrated_${this.state.currentUser.uid}`, 'dismissed');
                    }
                }

                async migrateLocalToCloud() {
                    if (this.state.authMode !== 'cloud' || !this.state.currentUser) return;
                    const localSermons = this.repo.getLocalSermonsForMigration();
                    if (localSermons.length === 0) {
                        document.getElementById('migrationBanner').classList.add('hidden');
                        return;
                    }

                    const btn = document.getElementById('migrateNowBtn');
                    btn.disabled = true;
                    btn.innerHTML = `<i class="fa-solid fa-circle-notch fa-spin"></i><span>Migrando...</span>`;

                    try {
                        await this.repo.importBatch(localSermons);
                        localStorage.setItem(`estante_migrated_${this.state.currentUser.uid}`, 'done');
                        document.getElementById('migrationBanner').classList.add('hidden');
                        this.showToast(`${localSermons.length} sermão(ões) migrado(s) para o Firestore!`);
                    } catch (error) {
                        console.error('Erro ao migrar para nuvem:', error);
                        if (error.code === 'permission-denied') {
                            document.getElementById('firestoreRulesBanner').classList.remove('hidden');
                        }
                        this.showToast('Falha ao migrar. Verifique as regras do Firestore.', 'error');
                    } finally {
                        btn.disabled = false;
                        btn.innerHTML = `<i class="fa-solid fa-cloud-arrow-up"></i><span>Migrar para Nuvem</span>`;
                    }
                }

                /* =============================================================
                   ESTÉTICA, DATAS E FILTROS
                ============================================================= */
                getThemeColor(tags) {
                    // A primeira tag é sempre o tema principal da lombada.
                    // Normalizamos acentos, caixa e espaços para manter a cor estável.
                    const rawTag = Array.isArray(tags) && tags.length
                        ? tags[0]
                        : (typeof tags === 'string' ? tags.split(',')[0] : 'Geral');
                    const primaryTag = String(rawTag || 'Geral')
                        .normalize('NFD')
                        .replace(/[\u0300-\u036f]/g, '')
                        .toLocaleLowerCase('pt-BR')
                        .trim()
                        .replace(/\s+/g, ' ') || 'geral';

                    // Hash FNV-1a de 32 bits: cada tema gera sua própria cor,
                    // sem ficar limitado a uma pequena lista de classes Tailwind.
                    let hash = 2166136261;
                    for (let i = 0; i < primaryTag.length; i++) {
                        hash ^= primaryTag.charCodeAt(i);
                        hash = Math.imul(hash, 16777619);
                    }
                    const unsignedHash = hash >>> 0;
                    const hue = unsignedHash % 360;
                    const saturation = 66 + ((unsignedHash >>> 9) % 13); // 66–78%
                    const lightness = 35 + ((unsignedHash >>> 17) % 11); // 35–45%
                    const bg = `hsl(${hue} ${saturation}% ${lightness}%)`;

                    return { bg, border: bg, badge: bg, primaryTag };
                }

                getStatusBadgeHTML(status) {
                    switch (status) {
                        case 'Pregado':
                            return `<span class="inline-flex items-center gap-1 text-[11px] font-medium px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700 border border-indigo-200">
                                <i class="fa-solid fa-microphone-lines text-[10px]"></i> Pregado
                            </span>`;
                        case 'Pronto':
                            return `<span class="inline-flex items-center gap-1 text-[11px] font-medium px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200">
                                <i class="fa-solid fa-check-circle text-[10px]"></i> Pronto
                            </span>`;
                        default:
                            return `<span class="inline-flex items-center gap-1 text-[11px] font-medium px-2 py-0.5 rounded-full bg-amber-50 text-amber-800 border border-amber-200">
                                <i class="fa-solid fa-pen-ruler text-[10px]"></i> Rascunho
                            </span>`;
                    }
                }

                formatDateBR(dateStr) {
                    if (!dateStr) return '';
                    const parts = dateStr.split('-');
                    if (parts.length !== 3) return dateStr;
                    return `${parts[2]}/${parts[1]}/${parts[0]}`;
                }

                getTimeAgoText(dateStr) {
                    if (!dateStr) return 'Nunca pregado';
                    const preachedDate = new Date(dateStr + 'T12:00:00');
                    const now = new Date();
                    const diffDays = Math.floor((now - preachedDate) / (1000 * 60 * 60 * 24));

                    if (diffDays < 0) return `Agendado (${this.formatDateBR(dateStr)})`;
                    if (diffDays === 0) return 'Pregado hoje';
                    if (diffDays === 1) return 'Pregado ontem';
                    if (diffDays < 30) return `Há ${diffDays} dias`;
                    const diffMonths = Math.floor(diffDays / 30);
                    if (diffMonths === 1) return 'Há 1 mês';
                    if (diffMonths < 12) return `Há ${diffMonths} meses`;
                    const diffYears = Math.floor(diffMonths / 12);
                    return diffYears === 1 ? 'Há 1 ano' : `Há ${diffYears} anos`;
                }

                getLastPreaching(sermon) {
                    if (!sermon.preachingHistory || sermon.preachingHistory.length === 0) return null;
                    return [...sermon.preachingHistory].sort((a, b) => new Date(b.date) - new Date(a.date))[0];
                }

                getFilteredSermons() {
                    const all = this.repo.getAll();
                    const q = this.state.searchQuery.toLowerCase().trim();

                    return all.filter(sermon => {
                        if (this.state.statusFilter !== 'ALL' && sermon.status !== this.state.statusFilter) {
                            return false;
                        }
                        if (this.state.themeFilter !== 'ALL') {
                            const hasTheme = (sermon.tags || []).some(
                                t => t.toLowerCase() === this.state.themeFilter.toLowerCase()
                            );
                            if (!hasTheme) return false;
                        }
                        if (q) {
                            const inTitle = (sermon.title || '').toLowerCase().includes(q);
                            const inScripture = (sermon.scripture || '').toLowerCase().includes(q);
                            const inSeries = (sermon.series || '').toLowerCase().includes(q);
                            const inSummary = (sermon.summary || '').toLowerCase().includes(q);
                            const inTags = (sermon.tags || []).some(t => t.toLowerCase().includes(q));
                            const inHistory = (sermon.preachingHistory || []).some(
                                h => (h.location || '').toLowerCase().includes(q) || (h.notes || '').toLowerCase().includes(q)
                            );
                            if (!inTitle && !inScripture && !inSeries && !inSummary && !inTags && !inHistory) {
                                return false;
                            }
                        }
                        return true;
                    }).sort((a, b) => this._compareSermons(a, b));
                }

                toggleListSort(field) {
                    if (this.state.sortField === field) {
                        this.state.sortDir = this.state.sortDir === 'asc' ? 'desc' : 'asc';
                    } else {
                        this.state.sortField = field;
                        this.state.sortDir = field === 'lastPreached' ? 'desc' : 'asc';
                    }
                    this.renderSermons();
                }

                _compareSermons(a, b) {
                    const dir = this.state.sortDir === 'asc' ? 1 : -1;
                    const field = this.state.sortField;

                    if (field === 'title') {
                        return (a.title || '').localeCompare(b.title || '', 'pt-BR') * dir;
                    }
                    if (field === 'theme') {
                        const ta = (a.tags && a.tags[0]) ? a.tags[0] : '';
                        const tb = (b.tags && b.tags[0]) ? b.tags[0] : '';
                        return ta.localeCompare(tb, 'pt-BR') * dir;
                    }
                    if (field === 'status') {
                        const order = { Rascunho: 1, Pronto: 2, Pregado: 3 };
                        return ((order[a.status] || 0) - (order[b.status] || 0)) * dir;
                    }
                    if (field === 'lastPreached') {
                        const la = this.getLastPreaching(a)?.date || '';
                        const lb = this.getLastPreaching(b)?.date || '';
                        if (!la && !lb) return 0;
                        if (!la) return 1;
                        if (!lb) return -1;
                        return la.localeCompare(lb) * dir;
                    }
                    // Fallback padrão: updatedAt
                    return (new Date(b.updatedAt || 0) - new Date(a.updatedAt || 0));
                }

                _getSortIconHTML(field) {
                    if (this.state.sortField !== field) {
                        return `<i class="fa-solid fa-sort text-[10px] opacity-35 group-hover:opacity-75 transition"></i>`;
                    }
                    return this.state.sortDir === 'asc'
                        ? `<i class="fa-solid fa-sort-up text-[10px] text-wood-700"></i>`
                        : `<i class="fa-solid fa-sort-down text-[10px] text-wood-700"></i>`;
                }

                /* =============================================================
                   RENDERIZAÇÃO DA ESTANTE, LISTA, FILTROS E MÉTRICAS
                ============================================================= */
                renderAll() {
                    this.renderThemeFilterOptions();
                    this.renderStats();
                    this.renderSermons();
                }

                renderThemeFilterOptions() {
                    const select = document.getElementById('themeFilter');
                    const currentVal = this.state.themeFilter;
                    const all = this.repo.getAll();
                    const themesSet = new Set();

                    all.forEach(s => (s.tags || []).forEach(t => themesSet.add(t.trim())));
                    const sortedThemes = Array.from(themesSet).sort((a, b) => a.localeCompare(b, 'pt-BR'));

                    select.innerHTML = `<option value="ALL">Todos os Temas</option>` +
                        sortedThemes.map(theme => `<option value="${this.escapeHtml(theme)}">${this.escapeHtml(theme)}</option>`).join('');

                    if (sortedThemes.includes(currentVal)) {
                        select.value = currentVal;
                    } else {
                        this.state.themeFilter = 'ALL';
                        select.value = 'ALL';
                    }
                }

                renderStats() {
                    const all = this.repo.getAll();
                    const total = all.length;
                    const preachedCount = all.filter(s => (s.preachingHistory && s.preachingHistory.length > 0) || s.status === 'Pregado').length;
                    const readyCount = all.filter(s => s.status === 'Pronto').length;
                    const totalDeliveries = all.reduce((acc, s) => acc + (s.preachingHistory ? s.preachingHistory.length : 0), 0);

                    document.getElementById('statsBar').innerHTML = `
                        <div class="bg-parchment-50 border border-parchment-200 rounded-2xl p-4 flex items-center gap-3.5 shadow-2xs">
                            <div class="w-10 h-10 rounded-xl bg-wood-600/15 text-wood-700 flex items-center justify-center text-base shrink-0">
                                <i class="fa-solid fa-book"></i>
                            </div>
                            <div>
                                <div class="text-xl font-bold text-parchment-900">${total}</div>
                                <div class="text-xs text-parchment-800/70">Sermões na Estante</div>
                            </div>
                        </div>

                        <div class="bg-parchment-50 border border-parchment-200 rounded-2xl p-4 flex items-center gap-3.5 shadow-2xs">
                            <div class="w-10 h-10 rounded-xl bg-indigo-100 text-indigo-700 flex items-center justify-center text-base shrink-0">
                                <i class="fa-solid fa-microphone-lines"></i>
                            </div>
                            <div>
                                <div class="text-xl font-bold text-parchment-900">${preachedCount}</div>
                                <div class="text-xs text-parchment-800/70">Já Pregados</div>
                            </div>
                        </div>

                        <div class="bg-parchment-50 border border-parchment-200 rounded-2xl p-4 flex items-center gap-3.5 shadow-2xs">
                            <div class="w-10 h-10 rounded-xl bg-emerald-100 text-emerald-700 flex items-center justify-center text-base shrink-0">
                                <i class="fa-solid fa-check-double"></i>
                            </div>
                            <div>
                                <div class="text-xl font-bold text-parchment-900">${readyCount}</div>
                                <div class="text-xs text-parchment-800/70">Prontos p/ Púlpito</div>
                            </div>
                        </div>

                        <div class="bg-parchment-50 border border-parchment-200 rounded-2xl p-4 flex items-center gap-3.5 shadow-2xs">
                            <div class="w-10 h-10 rounded-xl bg-amber-100 text-amber-800 flex items-center justify-center text-base shrink-0">
                                <i class="fa-solid fa-church"></i>
                            </div>
                            <div>
                                <div class="text-xl font-bold text-parchment-900">${totalDeliveries}</div>
                                <div class="text-xs text-parchment-800/70">Pregações Registradas</div>
                            </div>
                        </div>
                    `;
                }

                renderSermons() {
                    const container = document.getElementById('sermonsContainer');
                    const countEl = document.getElementById('resultsCount');

                    if (this.state.isLoadingCloud) {
                        countEl.textContent = 'Sincronizando com o Firestore...';
                        container.innerHTML = `
                            <div class="bg-parchment-50 border border-parchment-200 rounded-2xl p-12 text-center space-y-3">
                                <div class="w-12 h-12 rounded-full bg-wood-600/15 text-wood-700 mx-auto flex items-center justify-center text-xl">
                                    <i class="fa-solid fa-circle-notch fa-spin"></i>
                                </div>
                                <h3 class="font-serif text-lg font-bold text-parchment-900">Carregando sua estante na nuvem...</h3>
                                <p class="text-xs text-parchment-800/70">Aguardando resposta em tempo real do Cloud Firestore.</p>
                            </div>
                        `;
                        return;
                    }

                    let filtered = this.getFilteredSermons();
                    if (this.state.viewMode === 'list') {
                        filtered = this._applyListSpecificFilters(filtered);
                    }
                    countEl.textContent = filtered.length === 1
                        ? '1 sermão exibido'
                        : `${filtered.length} sermões exibidos`;

                    if (filtered.length === 0) {
                        container.innerHTML = `
                            <div class="bg-parchment-50 border border-dashed border-parchment-300 rounded-2xl p-12 text-center space-y-3">
                                <div class="w-14 h-14 rounded-2xl bg-parchment-200/80 text-wood-700 mx-auto flex items-center justify-center text-2xl">
                                    <i class="fa-solid fa-book-open"></i>
                                </div>
                                <h3 class="font-serif text-lg font-bold text-parchment-900">Nenhum sermão encontrado</h3>
                                <p class="text-sm text-parchment-800/70 max-w-md mx-auto">
                                    Ajuste os filtros de busca ou cadastre uma nova mensagem na sua estante.
                                </p>
                                <button type="button" onclick="app.openNewSermonChoiceModal()"
                                    class="mt-2 px-4 py-2 rounded-xl text-sm font-medium bg-wood-700 hover:bg-wood-800 text-parchment-50 transition inline-flex items-center gap-2 cursor-pointer">
                                    <i class="fa-solid fa-plus"></i> Novo Sermão
                                </button>
                            </div>
                        `;
                        return;
                    }

                    if (this.state.viewMode === 'calendar') {
                        const totalCal = this.repo.getCalendarEvents().length;
                        countEl.textContent = totalCal === 1 ? '1 pregação na agenda/histórico' : `${totalCal} pregações na agenda/histórico`;
                        container.innerHTML = this._renderCalendarView();
                    } else if (this.state.viewMode === 'shelf') {
                        container.innerHTML = `
                            <div class="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
                                ${filtered.map(s => this._renderShelfCard(s)).join('')}
                            </div>
                        `;
                    } else {
                        container.innerHTML = this._renderListTable(filtered);
                    }
                }

                _renderShelfCard(sermon) {
                    const color = this.getThemeColor(sermon.tags);
                    const lastPreach = this.getLastPreaching(sermon);
                    const preachCount = sermon.preachingHistory ? sermon.preachingHistory.length : 0;

                    const tagsHTML = (sermon.tags || []).slice(0, 3).map(tag => `
                        <span class="text-[11px] font-medium px-2 py-0.5 rounded-md bg-parchment-200/70 text-parchment-800">
                            ${this.escapeHtml(tag)}
                        </span>
                    `).join('');

                    const driveLinkBtn = sermon.driveUrl
                        ? `<a href="${this.escapeHtml(sermon.driveUrl)}" target="_blank" rel="noopener noreferrer"
                             onclick="event.stopPropagation()"
                             title="Abrir documento no Google Drive"
                             class="inline-flex items-center gap-1 text-xs font-medium text-wood-700 hover:text-wood-800 bg-amber-50 hover:bg-amber-100 border border-amber-200/80 px-2.5 py-1 rounded-lg transition">
                             <i class="fa-brands fa-google-drive"></i>
                             <span>Drive</span>
                           </a>`
                        : '';

                    const preachingInfoHTML = lastPreach
                        ? `<div class="text-xs text-parchment-800/80 flex items-center justify-between gap-2">
                             <span class="truncate" title="${this.escapeHtml(lastPreach.location)}">
                               <i class="fa-solid fa-church text-wood-600 mr-1"></i>
                               ${this.escapeHtml(lastPreach.location)}
                             </span>
                             <span class="text-[11px] font-medium text-wood-700 shrink-0">
                               ${this.getTimeAgoText(lastPreach.date)}
                             </span>
                           </div>`
                        : `<div class="text-xs text-parchment-800/55 italic flex items-center justify-between">
                             <span><i class="fa-regular fa-calendar mr-1"></i> Nenhuma pregação registrada</span>
                             <span class="text-[11px]">${preachCount}x</span>
                           </div>`;

                    return `
                        <article onclick="app.openDetailModal('${sermon.id}')"
                            class="book-card bg-parchment-50 border border-parchment-200 rounded-2xl overflow-hidden flex cursor-pointer shadow-2xs">
                            <div class="book-spine w-3.5 shrink-0" style="background-color: ${color.bg}"></div>

                            <div class="flex-1 p-5 flex flex-col justify-between gap-4 min-w-0">
                                <div class="space-y-2.5">
                                    <div class="flex items-center justify-between gap-2">
                                        <span class="font-serif text-xs font-semibold text-wood-700 bg-wood-600/10 px-2.5 py-0.5 rounded-md truncate">
                                            ${this.escapeHtml(sermon.scripture || 'Texto Livre')}
                                        </span>
                                        ${this.getStatusBadgeHTML(sermon.status)}
                                    </div>

                                    <h3 class="font-serif text-lg font-bold text-parchment-900 leading-snug line-clamp-2">
                                        ${this.escapeHtml(sermon.title)}
                                    </h3>

                                    ${sermon.series
                                        ? `<p class="text-xs text-parchment-800/65 italic truncate"><i class="fa-solid fa-layer-group mr-1 text-[10px]"></i> Série: ${this.escapeHtml(sermon.series)}</p>`
                                        : ''}

                                    ${sermon.summary
                                        ? `<p class="text-xs text-parchment-800/80 line-clamp-2 leading-relaxed">${this.escapeHtml(sermon.summary)}</p>`
                                        : ''}

                                    <div class="flex flex-wrap gap-1.5 pt-1">
                                        ${tagsHTML}
                                    </div>
                                </div>

                                <div class="pt-3 border-t border-parchment-200/80 space-y-2">
                                    ${preachingInfoHTML}
                                    <div class="flex items-center justify-between pt-0.5">
                                        <span class="text-[11px] text-parchment-800/60 font-medium">
                                            ${preachCount} ${preachCount === 1 ? 'pregação' : 'pregações'}
                                        </span>
                                        ${driveLinkBtn}
                                    </div>
                                </div>
                            </div>
                        </article>
                    `;
                }

                _getAvailableListThemes(sermons = this.repo.getAll()) {
                    const themes = new Set();
                    sermons.forEach(sermon => (sermon.tags || []).forEach(tag => {
                        const clean = String(tag || '').trim();
                        if (clean) themes.add(clean);
                    }));
                    return Array.from(themes).sort((a, b) => a.localeCompare(b, 'pt-BR'));
                }

                _applyListSpecificFilters(sermons) {
                    return sermons.filter(sermon => {
                        if (this.state.listStatusFilter !== 'ALL' && sermon.status !== this.state.listStatusFilter) {
                            return false;
                        }
                        const selectedThemes = this.state.listThemeFilters || [];
                        if (selectedThemes.length) {
                            const sermonThemes = (sermon.tags || []).map(tag => String(tag).toLocaleLowerCase('pt-BR'));
                            const matchesTheme = selectedThemes.some(theme => sermonThemes.includes(theme.toLocaleLowerCase('pt-BR')));
                            if (!matchesTheme) return false;
                        }
                        return true;
                    });
                }

                toggleListThemeFilter(theme, checked) {
                    const current = new Set(this.state.listThemeFilters || []);
                    if (checked) current.add(theme);
                    else current.delete(theme);
                    this.state.listThemeFilters = Array.from(current);
                    this.renderSermons();
                }

                setListStatusFilter(status) {
                    this.state.listStatusFilter = status;
                    this.renderSermons();
                }

                clearListThemeFilters() {
                    this.state.listThemeFilters = [];
                    this.renderSermons();
                }

                clearListFilters() {
                    this.state.listThemeFilters = [];
                    this.state.listStatusFilter = 'ALL';
                    this.renderSermons();
                }

                _renderListTable(sermons) {
                    const availableThemes = this._getAvailableListThemes();
                    const selectedThemes = this.state.listThemeFilters || [];
                    const activeThemeCount = selectedThemes.length;
                    const statusLabel = this.state.listStatusFilter === 'ALL' ? 'Todos' : this.state.listStatusFilter;
                    const hasListFilters = activeThemeCount > 0 || this.state.listStatusFilter !== 'ALL';
                    return `
                        <div class="bg-parchment-50 border border-parchment-200 rounded-2xl overflow-hidden shadow-2xs">
                            ${hasListFilters ? `<div class="px-4 py-2 border-b border-parchment-200 flex items-center justify-between gap-2 text-[11px] text-parchment-800"><span>Filtros ativos: ${activeThemeCount ? `${activeThemeCount} tema(s)` : ''}${activeThemeCount && this.state.listStatusFilter !== 'ALL' ? ' · ' : ''}${this.state.listStatusFilter !== 'ALL' ? `Status: ${this.escapeHtml(statusLabel)}` : ''}</span><button type="button" onclick="app.clearListFilters()" class="text-wood-700 hover:underline font-semibold">Limpar filtros</button></div>` : ''}
                            <div class="overflow-x-auto">
                                <table class="w-full text-left border-collapse">
                                    <thead>
                                        <tr class="bg-parchment-100 border-b border-parchment-200 text-[11px] font-semibold uppercase tracking-wider text-parchment-800/75 select-none">
                                            <th class="py-3.5 px-4">
                                                <button type="button" onclick="app.toggleListSort('title')" class="group inline-flex items-center gap-1.5 hover:text-parchment-900 transition cursor-pointer uppercase tracking-wider">
                                                    <span>Sermão / Texto Base</span>
                                                    ${this._getSortIconHTML('title')}
                                                </button>
                                            </th>
                                            <th class="py-3.5 px-4">
                                                <details class="relative inline-block normal-case" onclick="event.stopPropagation()">
                                                    <summary class="list-none group inline-flex items-center gap-1.5 hover:text-parchment-900 transition cursor-pointer uppercase tracking-wider">
                                                        <span>Temas</span>
                                                        <i class="fa-solid fa-filter text-[10px] ${activeThemeCount ? 'text-wood-700' : 'opacity-40'}"></i>
                                                        ${activeThemeCount ? `<span class="text-[9px] rounded-full bg-wood-700 text-white px-1.5 py-0.5">${activeThemeCount}</span>` : ''}
                                                    </summary>
                                                    <div class="absolute left-0 top-full mt-2 z-30 w-64 max-h-72 overflow-y-auto rounded-xl border border-parchment-300 bg-parchment-50 p-3 shadow-xl" onclick="event.stopPropagation()">
                                                        <div class="flex items-center justify-between gap-2 mb-2">
                                                            <span class="text-[10px] font-bold uppercase tracking-wider text-parchment-800">Filtrar temas</span>
                                                            <button type="button" onclick="app.clearListThemeFilters()" class="text-[10px] text-wood-700 hover:underline">Limpar</button>
                                                        </div>
                                                        <div class="space-y-1.5">
                                                            ${availableThemes.map(theme => `
                                                                <label class="flex items-center gap-2 text-xs text-parchment-900 cursor-pointer hover:bg-parchment-100 rounded-md px-1.5 py-1">
                                                                    <input type="checkbox" value="${this.escapeHtml(theme)}" ${selectedThemes.includes(theme) ? 'checked' : ''} onchange="app.toggleListThemeFilter(this.value, this.checked)" class="rounded border-parchment-400 text-wood-700 focus:ring-wood-600">
                                                                    <span>${this.escapeHtml(theme)}</span>
                                                                </label>
                                                            `).join('') || '<span class="text-xs text-parchment-700">Nenhum tema cadastrado.</span>'}
                                                        </div>
                                                    </div>
                                                </details>
                                            </th>
                                            <th class="py-3.5 px-4">
                                                <details class="relative inline-block normal-case" onclick="event.stopPropagation()">
                                                    <summary class="list-none group inline-flex items-center gap-1.5 hover:text-parchment-900 transition cursor-pointer uppercase tracking-wider">
                                                        <span>Status</span>
                                                        <i class="fa-solid fa-filter text-[10px] ${this.state.listStatusFilter !== 'ALL' ? 'text-wood-700' : 'opacity-40'}"></i>
                                                    </summary>
                                                    <div class="absolute left-0 top-full mt-2 z-30 w-44 rounded-xl border border-parchment-300 bg-parchment-50 p-3 shadow-xl" onclick="event.stopPropagation()">
                                                        <label class="block text-[10px] font-bold uppercase tracking-wider text-parchment-800 mb-2">Filtrar status</label>
                                                        <select onchange="app.setListStatusFilter(this.value)" class="w-full rounded-lg border border-parchment-300 bg-white px-2 py-2 text-xs text-parchment-900 focus:outline-none focus:ring-2 focus:ring-wood-600">
                                                            <option value="ALL" ${this.state.listStatusFilter === 'ALL' ? 'selected' : ''}>Todos</option>
                                                            <option value="Rascunho" ${this.state.listStatusFilter === 'Rascunho' ? 'selected' : ''}>Rascunho</option>
                                                            <option value="Pronto" ${this.state.listStatusFilter === 'Pronto' ? 'selected' : ''}>Pronto</option>
                                                            <option value="Pregado" ${this.state.listStatusFilter === 'Pregado' ? 'selected' : ''}>Pregado</option>
                                                        </select>
                                                    </div>
                                                </details>
                                            </th>
                                            <th class="py-3.5 px-4">
                                                <button type="button" onclick="app.toggleListSort('lastPreached')" class="group inline-flex items-center gap-1.5 hover:text-parchment-900 transition cursor-pointer uppercase tracking-wider">
                                                    <span>Última Pregação</span>
                                                    ${this._getSortIconHTML('lastPreached')}
                                                </button>
                                            </th>
                                            <th class="py-3.5 px-4 text-right">Ações</th>
                                        </tr>
                                    </thead>
                                    <tbody class="divide-y divide-parchment-200/80 text-sm">
                                        ${sermons.map(s => {
                                            const color = this.getThemeColor(s.tags);
                                            const last = this.getLastPreaching(s);
                                            return `
                                                <tr onclick="app.openDetailModal('${s.id}')" class="hover:bg-parchment-100/70 transition cursor-pointer">
                                                    <td class="py-3.5 px-4">
                                                        <div class="flex items-start gap-2.5">
                                                            <span class="w-2 h-8 rounded-full mt-0.5 shrink-0" style="background-color: ${color.bg}"></span>
                                                            <div>
                                                                <div class="font-serif font-bold text-parchment-900">${this.escapeHtml(s.title)}</div>
                                                                <div class="text-xs text-wood-700 font-medium">${this.escapeHtml(s.scripture || '')} ${s.series ? `• <span class="italic text-parchment-800/65">${this.escapeHtml(s.series)}</span>` : ''}</div>
                                                            </div>
                                                        </div>
                                                    </td>
                                                    <td class="py-3.5 px-4">
                                                        <div class="flex flex-wrap gap-1">
                                                            ${(s.tags || []).map(t => `<span class="text-[11px] px-2 py-0.5 rounded bg-parchment-200/70 text-parchment-800">${this.escapeHtml(t)}</span>`).join('')}
                                                        </div>
                                                    </td>
                                                    <td class="py-3.5 px-4 whitespace-nowrap">
                                                        ${this.getStatusBadgeHTML(s.status)}
                                                    </td>
                                                    <td class="py-3.5 px-4 text-xs text-parchment-800/80">
                                                        ${last
                                                            ? `<div><strong class="text-parchment-900">${this.escapeHtml(last.location)}</strong></div>
                                                               <div class="text-[11px] text-parchment-800/65">${this.formatDateBR(last.date)} (${this.getTimeAgoText(last.date)})</div>`
                                                            : `<span class="text-parchment-800/50 italic">Ainda não pregado</span>`}
                                                    </td>
                                                    <td class="py-3.5 px-4 text-right whitespace-nowrap" onclick="event.stopPropagation()">
                                                        ${s.driveUrl
                                                            ? `<a href="${this.escapeHtml(s.driveUrl)}" target="_blank" rel="noopener noreferrer" title="Abrir no Google Drive"
                                                                 class="inline-flex items-center justify-center w-8 h-8 rounded-lg bg-amber-50 hover:bg-amber-100 text-wood-700 border border-amber-200 transition mr-1">
                                                                 <i class="fa-brands fa-google-drive"></i>
                                                               </a>`
                                                            : ''}
                                                        <button type="button" onclick="app.openFormModal('${s.id}')" title="Editar"
                                                            class="inline-flex items-center justify-center w-8 h-8 rounded-lg bg-parchment-200/60 hover:bg-parchment-200 text-parchment-900 transition cursor-pointer">
                                                            <i class="fa-solid fa-pen text-xs"></i>
                                                        </button>
                                                    </td>
                                                </tr>
                                            `;
                                        }).join('')}
                                    </tbody>
                                </table>
                            </div>
                        </div>
                    `;
                }

                /* =============================================================
                   FILTROS E MODOS DE VISUALIZAÇÃO
                ============================================================= */
                handleFilterChange() {
                    const input = document.getElementById('searchInput');
                    this.state.searchQuery = input.value;
                    this.state.themeFilter = document.getElementById('themeFilter').value;
                    document.getElementById('clearSearchBtn').classList.toggle('hidden', !this.state.searchQuery);
                    this.renderSermons();
                }

                clearSearch() {
                    document.getElementById('searchInput').value = '';
                    this.handleFilterChange();
                }

                setStatusFilter(status) {
                    this.state.statusFilter = status;
                    document.querySelectorAll('.status-pill').forEach(btn => {
                        const isActive = btn.getAttribute('data-status') === status;
                        btn.classList.toggle('bg-wood-700', isActive);
                        btn.classList.toggle('text-parchment-50', isActive);
                        btn.classList.toggle('bg-parchment-100', !isActive);
                        btn.classList.toggle('text-parchment-800', !isActive);
                    });
                    this.renderSermons();
                }

                setViewMode(mode) {
                    this.state.viewMode = mode;
                    const activeCls = 'px-3 py-1.5 rounded-lg text-xs font-medium transition flex items-center gap-1.5 bg-parchment-50 text-wood-800 shadow-sm cursor-pointer';
                    const inactiveCls = 'px-3 py-1.5 rounded-lg text-xs font-medium transition flex items-center gap-1.5 text-parchment-800/70 hover:text-parchment-900 cursor-pointer';

                    document.getElementById('viewShelfBtn').className = mode === 'shelf' ? activeCls : inactiveCls;
                    document.getElementById('viewListBtn').className = mode === 'list' ? activeCls : inactiveCls;
                    document.getElementById('viewCalendarBtn').className = mode === 'calendar' ? activeCls : inactiveCls;
                    this.renderSermons();
                }

                /* =============================================================
                   CALENDÁRIO DE AGENDA E HISTÓRICO DE PREGAÇÕES
                ============================================================= */
                _renderCalendarView() {
                    const year = this.state.calendarYear;
                    const month = this.state.calendarMonth;
                    const monthNames = [
                        'Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho',
                        'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'
                    ];

                    const allEvents = this.repo.getCalendarEvents();
                    const eventsByDate = {};
                    for (const ev of allEvents) {
                        if (!eventsByDate[ev.date]) eventsByDate[ev.date] = [];
                        eventsByDate[ev.date].push(ev);
                    }

                    const firstDayOfMonth = new Date(year, month, 1);
                    const startWeekday = firstDayOfMonth.getDay(); // 0 = Dom
                    const daysInMonth = new Date(year, month + 1, 0).getDate();
                    const todayIso = getLocalIsoDate();

                    const cells = [];
                    for (let i = 0; i < startWeekday; i++) {
                        cells.push(`<div class="h-20 sm:h-24 rounded-xl bg-parchment-100/40 border border-parchment-200/40"></div>`);
                    }

                    for (let day = 1; day <= daysInMonth; day++) {
                        const mm = String(month + 1).padStart(2, '0');
                        const dd = String(day).padStart(2, '0');
                        const dateIso = `${year}-${mm}-${dd}`;
                        const dayEvents = eventsByDate[dateIso] || [];
                        const isSelected = this.state.selectedCalendarDate === dateIso;
                        const isToday = dateIso === todayIso;

                        const pillsHTML = dayEvents.slice(0, 2).map(ev => {
                            const pillStyle = ev.isFuture
                                ? 'bg-indigo-100 text-indigo-900 border-indigo-200'
                                : 'bg-emerald-100 text-emerald-900 border-emerald-200';
                            const label = ev.time ? `${ev.time} ${ev.location}` : ev.location;
                            return `<div class="${pillStyle} border text-[10px] font-medium px-1.5 py-0.5 rounded truncate" title="${this.escapeHtml(label)}">${this.escapeHtml(label)}</div>`;
                        }).join('');

                        const extraCount = dayEvents.length > 2
                            ? `<div class="text-[10px] font-semibold text-wood-700 px-1">+${dayEvents.length - 2} mais</div>`
                            : '';

                        cells.push(`
                            <button type="button" onclick="app.selectCalendarDay('${dateIso}')"
                                class="h-20 sm:h-24 rounded-xl p-1.5 sm:p-2 text-left flex flex-col justify-between transition cursor-pointer border ${
                                    isSelected
                                        ? 'bg-amber-50/90 border-wood-700 ring-2 ring-wood-600/30'
                                        : 'bg-white hover:bg-parchment-100/70 border-parchment-200'
                                }">
                                <div class="flex items-center justify-between w-full">
                                    <span class="text-xs font-bold ${
                                        isToday
                                            ? 'w-6 h-6 rounded-full bg-wood-700 text-white flex items-center justify-center'
                                            : 'text-parchment-900'
                                    }">${day}</span>
                                    ${dayEvents.length > 0
                                        ? `<span class="w-1.5 h-1.5 rounded-full ${dayEvents.some(e => e.isFuture) ? 'bg-indigo-600' : 'bg-emerald-600'}"></span>`
                                        : ''}
                                </div>
                                <div class="space-y-0.5 w-full overflow-hidden">
                                    ${pillsHTML}
                                    ${extraCount}
                                </div>
                            </button>
                        `);
                    }

                    const selectedDate = this.state.selectedCalendarDate || todayIso;
                    const selectedEvents = eventsByDate[selectedDate] || [];

                    const dayListHTML = selectedEvents.length > 0
                        ? selectedEvents.map(ev => {
                            const badge = ev.isFuture
                                ? `<span class="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-indigo-100 text-indigo-800">Futuro</span>`
                                : `<span class="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800">Histórico</span>`;

                            const sermonLine = ev.sermonTitle
                                ? `<div class="text-xs font-medium text-wood-700 mt-1">
                                     <i class="fa-solid fa-book-open mr-1"></i>${this.escapeHtml(ev.sermonTitle)}${ev.scripture ? ` (${this.escapeHtml(ev.scripture)})` : ''}
                                   </div>`
                                : `<div class="text-xs text-parchment-800/55 italic mt-1">Sem esboço vinculado</div>`;

                            const notesLine = ev.notes
                                ? `<p class="text-xs text-parchment-800/80 mt-1 bg-parchment-100/80 px-2.5 py-1.5 rounded-lg">${this.escapeHtml(ev.notes)}</p>`
                                : '';

                            return `
                                <div class="bg-white border border-parchment-200 rounded-xl p-3.5 space-y-1.5">
                                    <div class="flex items-start justify-between gap-2">
                                        <div>
                                            <div class="flex items-center gap-2 flex-wrap">
                                                ${badge}
                                                ${ev.time ? `<span class="text-xs font-bold text-parchment-900"><i class="fa-regular fa-clock mr-1 text-wood-700"></i>${this.escapeHtml(ev.time)}</span>` : ''}
                                            </div>
                                            <div class="text-sm font-bold text-parchment-900 mt-1">${this.escapeHtml(ev.location)}</div>
                                        </div>
                                        <div class="flex items-center gap-1 shrink-0">
                                            <button type="button" onclick="app.openCalendarScheduleModal('${ev.date}', '${this.escapeHtml(ev.id)}')" title="Editar"
                                                class="w-7 h-7 rounded-lg hover:bg-parchment-200/70 text-parchment-800 flex items-center justify-center transition cursor-pointer">
                                                <i class="fa-solid fa-pen text-[11px]"></i>
                                            </button>
                                            <button type="button" onclick="app.deleteCalendarEvent('${this.escapeHtml(ev.id)}')" title="Excluir"
                                                class="w-7 h-7 rounded-lg hover:bg-rose-50 text-parchment-800/60 hover:text-rose-700 flex items-center justify-center transition cursor-pointer">
                                                <i class="fa-solid fa-trash-can text-[11px]"></i>
                                            </button>
                                        </div>
                                    </div>
                                    ${sermonLine}
                                    ${notesLine}
                                </div>
                            `;
                        }).join('')
                        : `<div class="bg-white border border-dashed border-parchment-300 rounded-xl p-6 text-center space-y-2">
                             <p class="text-xs text-parchment-800/70">Nenhuma pregação marcada em <strong>${this.formatDateBR(selectedDate)}</strong>.</p>
                             <button type="button" onclick="app.openCalendarScheduleModal('${selectedDate}')"
                                 class="px-3.5 py-1.5 rounded-lg text-xs font-semibold bg-wood-700 hover:bg-wood-800 text-white transition cursor-pointer">
                                 Marcar neste dia
                             </button>
                           </div>`;

                    return `
                        <div class="grid grid-cols-1 lg:grid-cols-3 gap-5">
                            <div class="lg:col-span-2 bg-parchment-50 border border-parchment-200 rounded-2xl p-4 sm:p-5 shadow-2xs space-y-4">
                                <div class="flex items-center justify-between gap-2">
                                    <h2 class="font-serif text-lg font-bold text-parchment-900">
                                        ${monthNames[month]} de ${year}
                                    </h2>
                                    <div class="flex items-center gap-1.5">
                                        <button type="button" onclick="app.changeCalendarMonth(-1)" title="Mês anterior"
                                            class="w-8 h-8 rounded-lg bg-white border border-parchment-300 hover:bg-parchment-100 text-parchment-900 flex items-center justify-center transition cursor-pointer">
                                            <i class="fa-solid fa-chevron-left text-xs"></i>
                                        </button>
                                        <button type="button" onclick="app.goToTodayInCalendar()"
                                            class="px-2.5 py-1.5 rounded-lg bg-white border border-parchment-300 hover:bg-parchment-100 text-xs font-medium text-parchment-900 transition cursor-pointer">
                                            Hoje
                                        </button>
                                        <button type="button" onclick="app.changeCalendarMonth(1)" title="Próximo mês"
                                            class="w-8 h-8 rounded-lg bg-white border border-parchment-300 hover:bg-parchment-100 text-parchment-900 flex items-center justify-center transition cursor-pointer">
                                            <i class="fa-solid fa-chevron-right text-xs"></i>
                                        </button>
                                    </div>
                                </div>

                                <div class="grid grid-cols-7 gap-1.5 text-center text-[11px] font-semibold uppercase tracking-wider text-parchment-800/65">
                                    <div>Dom</div><div>Seg</div><div>Ter</div><div>Qua</div><div>Qui</div><div>Sex</div><div>Sáb</div>
                                </div>

                                <div class="grid grid-cols-7 gap-1.5">
                                    ${cells.join('')}
                                </div>

                                <div class="flex flex-wrap items-center gap-4 text-[11px] text-parchment-800/70 pt-1">
                                    <span class="inline-flex items-center gap-1.5"><span class="w-2.5 h-2.5 rounded-full bg-indigo-600"></span> Agenda futura</span>
                                    <span class="inline-flex items-center gap-1.5"><span class="w-2.5 h-2.5 rounded-full bg-emerald-600"></span> Histórico / Realizado</span>
                                    <span class="text-parchment-800/55">Clique em qualquer dia para ver ou marcar.</span>
                                </div>
                            </div>

                            <div class="bg-parchment-50 border border-parchment-200 rounded-2xl p-4 sm:p-5 shadow-2xs space-y-4">
                                <div class="flex items-center justify-between gap-2 border-b border-parchment-200 pb-3">
                                    <div>
                                        <span class="text-[11px] font-semibold uppercase tracking-wider text-wood-700">Dia selecionado</span>
                                        <h3 class="font-serif text-base font-bold text-parchment-900">${this.formatDateBR(selectedDate)}</h3>
                                    </div>
                                    <button type="button" onclick="app.openCalendarScheduleModal('${selectedDate}')"
                                        class="px-3 py-1.5 rounded-xl text-xs font-semibold bg-wood-700 hover:bg-wood-800 text-white transition flex items-center gap-1.5 cursor-pointer">
                                        <i class="fa-solid fa-plus"></i>
                                        <span>Marcar</span>
                                    </button>
                                </div>

                                <div class="space-y-2.5 max-h-[420px] overflow-y-auto pr-0.5">
                                    ${dayListHTML}
                                </div>
                            </div>
                        </div>
                    `;
                }

                selectCalendarDay(dateIso) {
                    this.state.selectedCalendarDate = dateIso;
                    const parts = dateIso.split('-');
                    if (parts.length === 3) {
                        this.state.calendarYear = Number(parts[0]);
                        this.state.calendarMonth = Number(parts[1]) - 1;
                    }
                    this.renderSermons();
                }

                changeCalendarMonth(delta) {
                    const d = new Date(this.state.calendarYear, this.state.calendarMonth + delta, 1);
                    this.state.calendarYear = d.getFullYear();
                    this.state.calendarMonth = d.getMonth();
                    this.renderSermons();
                }

                goToTodayInCalendar() {
                    const now = new Date();
                    this.state.calendarYear = now.getFullYear();
                    this.state.calendarMonth = now.getMonth();
                    this.state.selectedCalendarDate = getLocalIsoDate(now);
                    this.renderSermons();
                }

                openCalendarScheduleModal(defaultDate = null, editEventId = null) {
                    const modal = document.getElementById('calendarScheduleModal');
                    const form = document.getElementById('calendarScheduleForm');
                    form.reset();

                    const select = document.getElementById('calSermonSelect');
                    const sermons = this.repo.getAll().sort((a, b) => (a.title || '').localeCompare(b.title || '', 'pt-BR'));
                    select.innerHTML = `<option value="">Sem esboço vinculado (deixar em branco)</option>` +
                        sermons.map(s => `<option value="${this.escapeHtml(s.id)}">${this.escapeHtml(s.title)}${s.scripture ? ` — ${this.escapeHtml(s.scripture)}` : ''}</option>`).join('');

                    document.getElementById('calEditingEventId').value = '';
                    document.getElementById('calEditingSermonId').value = '';
                    document.getElementById('calDateInput').value = defaultDate || this.state.selectedCalendarDate || getLocalIsoDate();
                    document.getElementById('calendarModalTitle').textContent = 'Marcar Pregação';

                    if (editEventId) {
                        const ev = this.repo.getCalendarEvents().find(item => item.id === editEventId);
                        if (ev) {
                            document.getElementById('calendarModalTitle').textContent = 'Editar Pregação';
                            document.getElementById('calEditingEventId').value = ev.id;
                            document.getElementById('calEditingSermonId').value = ev.sermonId || '';
                            document.getElementById('calDateInput').value = ev.date;
                            document.getElementById('calTimeInput').value = ev.time || '';
                            document.getElementById('calLocationInput').value = ev.location || '';
                            select.value = ev.sermonId || '';
                            document.getElementById('calNotesInput').value = ev.notes || '';
                        }
                    }

                    this.updateCalNotesCounter();
                    modal.classList.remove('hidden');
                    modal.classList.add('flex');
                    document.getElementById('calLocationInput').focus();
                }

                closeCalendarScheduleModal() {
                    const modal = document.getElementById('calendarScheduleModal');
                    modal.classList.add('hidden');
                    modal.classList.remove('flex');
                }

                updateCalNotesCounter() {
                    const input = document.getElementById('calNotesInput');
                    const counter = document.getElementById('calNotesCounter');
                    if (input && counter) {
                        counter.textContent = `${input.value.length}/180`;
                    }
                }

                async handleCalendarScheduleSubmit(event) {
                    event.preventDefault();
                    const btn = document.getElementById('calSaveBtn');
                    btn.disabled = true;

                    const date = document.getElementById('calDateInput').value;
                    const time = document.getElementById('calTimeInput').value;
                    const location = document.getElementById('calLocationInput').value;
                    const sermonId = document.getElementById('calSermonSelect').value;
                    const notes = document.getElementById('calNotesInput').value;
                    const editingId = document.getElementById('calEditingEventId').value || null;

                    try {
                        await this.repo.saveCalendarEntry({
                            id: editingId,
                            sermonId,
                            date,
                            time,
                            location,
                            notes
                        });
                        this.state.selectedCalendarDate = date;
                        const parts = date.split('-');
                        if (parts.length === 3) {
                            this.state.calendarYear = Number(parts[0]);
                            this.state.calendarMonth = Number(parts[1]) - 1;
                        }
                        this.closeCalendarScheduleModal();
                        this.renderAll();
                        this.showToast('Pregação salva na agenda!');
                    } catch (error) {
                        console.error('Erro ao salvar pregação na agenda:', error);
                        this.showToast('Erro ao salvar pregação na agenda.', 'error');
                    } finally {
                        btn.disabled = false;
                    }
                }

                async deleteCalendarEvent(eventId) {
                    try {
                        await this.repo.deleteCalendarEntry(eventId);
                        this.renderAll();
                        this.showToast('Registro removido da agenda.');
                    } catch (error) {
                        console.error('Erro ao remover pregação:', error);
                        this.showToast('Erro ao remover registro.', 'error');
                    }
                }

                /* =============================================================
                   MODAL 0: ESCOLHA INICIAL DE NOVO SERMÃO
                ============================================================= */
                openNewSermonChoiceModal() {
                    document.getElementById('quickNewDocTitleInput').value = '';
                    const modal = document.getElementById('newSermonChoiceModal');
                    modal.classList.remove('hidden');
                    modal.classList.add('flex');
                    document.getElementById('quickNewDocTitleInput').focus();
                }

                closeNewSermonChoiceModal() {
                    const modal = document.getElementById('newSermonChoiceModal');
                    modal.classList.add('hidden');
                    modal.classList.remove('flex');
                }

                startLinkExistingFromChoice() {
                    this.closeNewSermonChoiceModal();
                    this.openFormModal(null, { triggerPicker: true });
                }

                startManualSermonFromChoice() {
                    this.closeNewSermonChoiceModal();
                    this.openFormModal(null, { triggerPicker: false });
                }

                /* =============================================================
                   MODAL 1: CADASTRO / EDIÇÃO + BIBLIOTECÁRIO DIGITAL (IA)
                ============================================================= */
                openFormModal(sermonId = null, options = {}) {
                    const modal = document.getElementById('formModal');
                    const form = document.getElementById('sermonForm');
                    const titleEl = document.getElementById('formModalTitle');

                    form.reset();
                    this.clearPendingUpload();
                    this.pendingLinkedDriveDocument = null;
                    this.linkedDriveFileMeta = null;
                    document.getElementById('sermonId').value = '';
                    document.getElementById('driveFileIdInput').value = '';
                    document.getElementById('driveFolderIdInput').value = '';
                    document.getElementById('aiRawSermonInput').value = '';

                    if (sermonId) {
                        const sermon = this.repo.getById(sermonId);
                        if (!sermon) return;
                        titleEl.textContent = 'Editar Ficha do Sermão';
                        document.getElementById('sermonId').value = sermon.id;
                        document.getElementById('titleInput').value = sermon.title || '';
                        document.getElementById('scriptureInput').value = sermon.scripture || '';
                        document.getElementById('seriesInput').value = sermon.series || '';
                        document.getElementById('statusInput').value = sermon.status || 'Rascunho';
                        document.getElementById('tagsInput').value = (sermon.tags || []).join(', ');
                        document.getElementById('driveUrlInput').value = sermon.driveUrl || '';
                        document.getElementById('driveFileIdInput').value = sermon.driveFileId || this._extractDriveFileId(sermon.driveUrl || '');
                        document.getElementById('driveFolderIdInput').value = sermon.driveFolderId || '';
                        document.getElementById('summaryInput').value = sermon.summary || '';
                    } else {
                        titleEl.textContent = 'Catalogar Novo Sermão';
                    }

                    this._refreshApiKeyUI();
                    modal.classList.remove('hidden');
                    modal.classList.add('flex');
                    document.getElementById('titleInput').focus();

                    if (options.triggerPicker) {
                        setTimeout(() => this.openDrivePicker(), 120);
                    }
                }

                /* =============================================================
                   UPLOAD DE ARQUIVO DO COMPUTADOR (.docx / .pdf / .txt / .md / .rtf / .odt)
                ============================================================= */
                _loadExternalScript(src) {
                    this._scriptPromises = this._scriptPromises || {};
                    if (!this._scriptPromises[src]) {
                        this._scriptPromises[src] = new Promise((resolve, reject) => {
                            const el = document.createElement('script');
                            el.src = src;
                            let settled = false;
                            const loadTimeout = setTimeout(() => {
                                if (settled) return;
                                settled = true;
                                el.remove();
                                delete this._scriptPromises[src];
                                reject(new Error('O serviço externo demorou para carregar. Verifique sua conexão e tente novamente.'));
                            }, 20000);
                            el.onload = () => {
                                if (settled) return;
                                settled = true;
                                clearTimeout(loadTimeout);
                                resolve();
                            };
                            el.onerror = () => {
                                if (settled) return;
                                settled = true;
                                clearTimeout(loadTimeout);
                                delete this._scriptPromises[src];
                                reject(new Error('Não foi possível carregar a biblioteca externa. Verifique sua conexão e tente novamente.'));
                            };
                            document.head.appendChild(el);
                        });
                    }
                    return this._scriptPromises[src];
                }

                _rtfToPlainText(raw) {
                    // Leitor RTF local: interpreta texto, parágrafos, tabulações, Unicode e escapes hexadecimais.
                    // Ignora grupos de metadados/fontes/imagens para não poluir o conteúdo exibido.
                    const skipDestinations = new Set(['fonttbl','colortbl','stylesheet','info','pict','object','header','footer','filetbl','listtable','listoverridetable','generator','xmlnstbl']);
                    let out = '', depth = 0, skipDepth = -1, uc = 1, fallback = 0;
                    for (let i = 0; i < raw.length; i++) {
                        const ch = raw[i];
                        if (ch === '{') { depth++; continue; }
                        if (ch === '}') { if (skipDepth === depth) skipDepth = -1; depth = Math.max(0, depth - 1); continue; }
                        if (skipDepth >= 0) continue;
                        if (ch !== '\\') { if (fallback > 0) { fallback--; continue; } if (ch !== '\r' && ch !== '\n') out += ch; continue; }
                        const next = raw[++i];
                        if (!next) break;
                        if (next === '\\' || next === '{' || next === '}') { if (fallback > 0) fallback--; else out += next; continue; }
                        if (next === "'") {
                            const hex = raw.slice(i + 1, i + 3); i += 2;
                            if (fallback > 0) fallback--; else if (/^[0-9a-f]{2}$/i.test(hex)) out += String.fromCharCode(parseInt(hex, 16));
                            continue;
                        }
                        if (next === '*') {
                            let j = i + 1; while (j < raw.length && /\s/.test(raw[j])) j++;
                            const m = raw.slice(j).match(/^([a-zA-Z]+)/);
                            if (m && skipDestinations.has(m[1].toLowerCase())) skipDepth = depth;
                            continue;
                        }
                        if (!/[a-zA-Z]/.test(next)) {
                            if (next === '~') out += '\u00a0';
                            else if (next === '-') out += '\u00ad';
                            else if (next === '_') out += '\u2011';
                            continue;
                        }
                        let word = next;
                        while (i + 1 < raw.length && /[a-zA-Z]/.test(raw[i + 1])) word += raw[++i];
                        let num = '';
                        if (raw[i + 1] === '-') num += raw[++i];
                        while (i + 1 < raw.length && /\d/.test(raw[i + 1])) num += raw[++i];
                        if (raw[i + 1] === ' ') i++;
                        if (skipDestinations.has(word.toLowerCase())) { skipDepth = depth; continue; }
                        const n = num ? Number(num) : null;
                        if (word === 'uc' && n !== null) uc = Math.max(0, Math.min(8, n));
                        else if (word === 'u' && n !== null) { if (fallback > 0) fallback = 0; out += String.fromCharCode((n + 65536) % 65536); fallback = uc; }
                        else if (word === 'par' || word === 'line') out += '\n';
                        else if (word === 'tab') out += '\t';
                        else if (word === 'emdash') out += '\u2014';
                        else if (word === 'endash') out += '\u2013';
                        else if (word === 'bullet') out += '\u2022';
                        else if (word === 'lquote') out += '\u2018';
                        else if (word === 'rquote') out += '\u2019';
                        else if (word === 'ldblquote') out += '\u201c';
                        else if (word === 'rdblquote') out += '\u201d';
                    }
                    return out.replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
                }

                async _renderMarkdownInReader(file) {
                    await this._loadExternalScript('https://cdn.jsdelivr.net/npm/marked@12.0.2/marked.min.js');
                    await this._loadExternalScript('https://cdnjs.cloudflare.com/ajax/libs/dompurify/3.1.6/purify.min.js');
                    if (!window.marked || !window.DOMPurify) throw new Error('Não foi possível carregar os componentes de leitura Markdown.');
                    const markdown = await file.text();
                    const html = window.marked.parse(markdown, { breaks: true, gfm: true });
                    const safeHtml = window.DOMPurify.sanitize(html, { USE_PROFILES: { html: true } });
                    const content = document.getElementById('sermonReaderContent');
                    content.innerHTML = `<article class="w-full max-w-3xl mx-auto text-sm sm:text-base leading-7 text-parchment-900 space-y-3 [&_h1]:text-2xl [&_h1]:font-bold [&_h1]:mt-6 [&_h2]:text-xl [&_h2]:font-bold [&_h2]:mt-5 [&_h3]:text-lg [&_h3]:font-semibold [&_p]:my-3 [&_ul]:list-disc [&_ul]:pl-6 [&_ol]:list-decimal [&_ol]:pl-6 [&_blockquote]:border-l-4 [&_blockquote]:border-wood-400 [&_blockquote]:pl-4 [&_blockquote]:italic [&_code]:bg-parchment-200 [&_code]:px-1 [&_pre]:bg-parchment-200 [&_pre]:p-3 [&_pre]:rounded-xl [&_a]:underline">${safeHtml}</article>`;
                }

                async _renderTextInReader(file) {
                    const text = await file.text();
                    const content = document.getElementById('sermonReaderContent');
                    content.innerHTML = '';
                    const pre = document.createElement('pre');
                    pre.className = 'max-w-3xl mx-auto whitespace-pre-wrap break-words text-sm leading-7 text-parchment-900 font-mono';
                    pre.textContent = text;
                    content.appendChild(pre);
                }

                async _loadCupertinoFiles() {
                    // Biblioteca ESM executada no navegador; o original nunca é modificado.
                    if (!window.__estanteCupertinoFilesPromise) {
                        window.__estanteCupertinoFilesPromise = import('https://cdn.jsdelivr.net/npm/cupertino-files@0.6.0/+esm');
                    }
                    const library = await window.__estanteCupertinoFilesPromise;
                    if (!library?.PagesDocument?.load) throw new Error('A biblioteca de leitura do Apple Pages não disponibilizou o interpretador esperado.');
                    return library;
                }

                async _extractPagesMarkdown(file) {
                    const library = await this._loadCupertinoFiles();
                    const bytes = new Uint8Array(await file.arrayBuffer());
                    let document;
                    try {
                        document = library.PagesDocument.load(bytes);
                    } catch (error) {
                        const message = error?.message || 'Formato Pages não reconhecido.';
                        throw new Error(/password|encrypted/i.test(message)
                            ? 'Este arquivo Pages está protegido por senha e não pode ser lido pela Estante.'
                            : `Não foi possível interpretar este arquivo Pages. Ele pode usar um formato antigo ou conter estruturas ainda não suportadas. Detalhe: ${message}`);
                    }
                    const markdown = document.toMarkdown();
                    if (typeof markdown !== 'string' || !markdown.trim()) {
                        throw new Error('O arquivo Pages foi aberto, mas não foi encontrado conteúdo textual compatível para leitura.');
                    }
                    return markdown;
                }

                async _openPagesCacheDb() {
                    if (!('indexedDB' in window)) throw new Error('Armazenamento local indisponível.');
                    if (!window.__estantePagesCacheDbPromise) {
                        window.__estantePagesCacheDbPromise = new Promise((resolve, reject) => {
                            const request = indexedDB.open('estante_homiletica_pages_cache', 1);
                            request.onupgradeneeded = () => {
                                const db = request.result;
                                if (!db.objectStoreNames.contains('markdown')) db.createObjectStore('markdown', { keyPath: 'fileId' });
                            };
                            request.onsuccess = () => resolve(request.result);
                            request.onerror = () => reject(request.error || new Error('Não foi possível abrir o cache local.'));
                        });
                    }
                    return window.__estantePagesCacheDbPromise;
                }

                async _getCachedPagesMarkdown(fileId) {
                    const db = await this._openPagesCacheDb();
                    return new Promise((resolve, reject) => {
                        const tx = db.transaction('markdown', 'readonly');
                        const request = tx.objectStore('markdown').get(fileId);
                        request.onsuccess = () => resolve(request.result || null);
                        request.onerror = () => reject(request.error || new Error('Falha ao consultar o cache Pages.'));
                    });
                }

                async _saveCachedPagesMarkdown(fileId, signature, markdown) {
                    const db = await this._openPagesCacheDb();
                    return new Promise((resolve, reject) => {
                        const tx = db.transaction('markdown', 'readwrite');
                        tx.objectStore('markdown').put({
                            fileId, signature, markdown, parserVersion: 1,
                            cachedAt: new Date().toISOString()
                        });
                        tx.oncomplete = () => resolve(true);
                        tx.onerror = () => reject(tx.error || new Error('Falha ao salvar o cache Pages.'));
                        tx.onabort = () => reject(tx.error || new Error('O cache Pages foi cancelado.'));
                    });
                }

                async _getPagesMarkdownForDriveFile(fileId, token, fallbackName) {
                    let signature = '';
                    try {
                        const metaRes = await this._fetchWithTimeout(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?fields=id,name,modifiedTime,md5Checksum,size`, {
                            headers: { Authorization: `Bearer ${token}` }
                        });
                        if (metaRes.ok) {
                            const meta = await metaRes.json();
                            signature = [meta.modifiedTime || '', meta.md5Checksum || '', meta.size || ''].join('|');
                        } else {
                            console.warn('Não foi possível verificar a versão do Pages no Drive; a leitura será feita sem reutilizar o cache.', metaRes.status);
                        }
                    } catch (metadataError) {
                        console.warn('Falha ao consultar a versão do Pages no Drive:', metadataError);
                    }

                    if (signature) {
                        try {
                            const cached = await this._getCachedPagesMarkdown(fileId);
                            if (cached?.markdown && cached.signature === signature && cached.parserVersion === 1) {
                                return { markdown: cached.markdown, fromCache: true };
                            }
                        } catch (cacheReadError) {
                            console.warn('Cache Pages indisponível; será feita nova interpretação:', cacheReadError);
                        }
                    }

                    const res = await this._fetchWithTimeout(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?alt=media`, {
                        headers: { Authorization: `Bearer ${token}` }
                    });
                    if (!res.ok) throw new Error(res.status === 403 || res.status === 404
                        ? 'A conta Google conectada não tem permissão para ler este arquivo.'
                        : `Falha ao baixar o original (${res.status}).`);
                    const blob = await res.blob();
                    const file = new File([blob], fallbackName || 'documento.pages', { type: 'application/vnd.apple.pages' });
                    const markdown = await this._extractPagesMarkdown(file);
                    if (signature) {
                        try { await this._saveCachedPagesMarkdown(fileId, signature, markdown); }
                        catch (cacheWriteError) { console.warn('Não foi possível guardar a leitura Pages em cache:', cacheWriteError); }
                    }
                    return { markdown, fromCache: false };
                }

                _setPagesCompatibilityWarning(show) {
                    const warning = document.getElementById('pagesCompatibilityWarning');
                    if (warning) warning.classList.toggle('hidden', !show);
                }

                async _extractTextFromFile(file) {
                    const ext = (file.name.split('.').pop() || '').toLowerCase();
                    const MAX_CHARS = 60000;

                    if (ext === 'txt' || ext === 'md') return (await file.text()).slice(0, MAX_CHARS);

                    if (ext === 'pages') return (await this._extractPagesMarkdown(file)).slice(0, MAX_CHARS);

                    if (ext === 'rtf') {
                        const raw = await file.text();
                        return this._rtfToPlainText(raw).slice(0, MAX_CHARS);
                    }

                    if (ext === 'odt') {
                        await this._loadExternalScript('https://cdnjs.cloudflare.com/ajax/libs/jszip/3.10.1/jszip.min.js');
                        const zip = await window.JSZip.loadAsync(await file.arrayBuffer());
                        const contentFile = zip.file('content.xml');
                        if (!contentFile) throw new Error('O arquivo ODT não contém content.xml legível.');
                        const xml = await contentFile.async('text');
                        const doc = new DOMParser().parseFromString(xml, 'application/xml');
                        const paragraphs = [...doc.getElementsByTagName('*')].filter(el => ['p', 'h'].includes((el.localName || '').toLowerCase()));
                        return paragraphs.map(el => el.textContent || '').join('\n\n').slice(0, MAX_CHARS);
                    }

                    if (ext === 'docx') {
                        await this._loadExternalScript('https://cdnjs.cloudflare.com/ajax/libs/mammoth/1.6.0/mammoth.browser.min.js');
                        const result = await window.mammoth.extractRawText({ arrayBuffer: await file.arrayBuffer() });
                        return (result.value || '').slice(0, MAX_CHARS);
                    }

                    if (ext === 'pdf') {
                        await this._loadExternalScript('https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js');
                        const pdfjs = window.pdfjsLib;
                        pdfjs.GlobalWorkerOptions.workerSrc = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
                        const pdf = await pdfjs.getDocument({ data: await file.arrayBuffer() }).promise;
                        let out = '';
                        for (let i = 1; i <= pdf.numPages && out.length < MAX_CHARS; i++) {
                            const page = await pdf.getPage(i);
                            const content = await page.getTextContent();
                            out += content.items.map(it => it.str + (it.hasEOL ? '\n' : ' ')).join('') + '\n\n';
                        }
                        return out.replace(/[ \t]+\n/g, '\n').trim().slice(0, MAX_CHARS);
                    }

                    throw new Error('Formato não suportado. Use .docx, .pdf, .txt, .md, .rtf, .odt ou .pages.');
                }

                startUploadFromChoice() {
                    this.closeNewSermonChoiceModal();
                    this.openFormModal(null, { triggerPicker: false });
                    // Chamado direto no clique do usuário, para o navegador permitir abrir o seletor de arquivos
                    document.getElementById('sermonFileInput').click();
                }

                pickSermonFileFromComputer() {
                    document.getElementById('sermonFileInput').click();
                }

                _formatFileSize(bytes) {
                    if (bytes < 1024) return `${bytes} B`;
                    if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
                    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
                }

                _renderPendingUploadChip(statusText = '') {
                    const chip = document.getElementById('pendingUploadChip');
                    const file = this.pendingUploadFile;
                    if (!file) {
                        chip.classList.add('hidden');
                        chip.innerHTML = '';
                        return;
                    }
                    chip.classList.remove('hidden');
                    chip.innerHTML = `
                        <div class="flex items-center gap-2 min-w-0">
                            <i class="fa-solid fa-cloud-arrow-up text-indigo-700 shrink-0"></i>
                            <span class="truncate"><strong>${this.escapeHtml(file.name)}</strong> (${this._formatFileSize(file.size)})</span>
                            <span class="text-indigo-900/70 shrink-0">${this.escapeHtml(statusText || '· será enviado ao Drive ao salvar')}</span>
                        </div>
                        <button type="button" onclick="app.clearPendingUpload()" title="Remover arquivo"
                            class="text-indigo-800/70 hover:text-rose-700 p-1 cursor-pointer shrink-0">
                            <i class="fa-solid fa-xmark"></i>
                        </button>`;
                }

                clearPendingUpload() {
                    this.pendingUploadFile = null;
                    this.pendingUploadText = '';
                    this.pendingDocumentMode = 'read-only';
                    const chip = document.getElementById('pendingUploadChip');
                    if (chip) {
                        chip.classList.add('hidden');
                        chip.innerHTML = '';
                    }
                }

                async handleSermonFileSelected(event) {
                    return this._withBusyOperation('local-file-read', 'Lendo o arquivo selecionado...', () => this._handleSermonFileSelectedInternal(event));
                }

                async _handleSermonFileSelectedInternal(event) {
                    const file = event.target.files[0];
                    event.target.value = '';
                    if (!file) return;
                    const ext = (file.name.split('.').pop() || '').toLowerCase();
                    if (ext === 'doc') {
                        this.showToast('Arquivos .doc antigos precisam ser salvos como .docx ou .pdf antes do envio.', 'error');
                        return;
                    }
                    if (!['docx', 'pdf', 'txt', 'md', 'rtf', 'odt', 'pages'].includes(ext)) {
                        this.showToast('Formato não suportado. São aceitos .docx, .pdf, .txt, .md, .rtf, .odt e .pages.', 'error');
                        return;
                    }
                    if (file.size > 25 * 1024 * 1024) {
                        this.showToast('Arquivo muito grande (limite de 25 MB).', 'error');
                        return;
                    }

                    this.pendingUploadFile = file;
                    this.pendingUploadText = '';
                    this.pendingDocumentMode = ext === 'docx' ? 'native' : 'read-only';
                    this._renderPendingUploadChip('· lendo o conteúdo...');
                    let text = '';
                    this._setBusy('Lendo o arquivo...');
                    try {
                        text = (await this._extractTextFromFile(file)).trim();
                    } catch (err) {
                        console.error('Erro ao ler o arquivo enviado:', err);
                        this.showToast(err.message || 'Não foi possível ler o conteúdo do arquivo.', 'error');
                    }
                    this._setBusy(null);
                    if (this.pendingUploadFile !== file) return;
                    this.pendingUploadText = text;
                    this._renderPendingUploadChip();

                    const titleField = document.getElementById('titleInput');
                    if (!titleField.value.trim()) titleField.value = file.name.replace(/\.(docx|pdf|txt|md|rtf|odt|pages)$/i, '');

                    if (text) {
                        document.getElementById('aiRawSermonInput').value = text;
                    } else {
                        this.showToast('Não foi possível extrair texto (PDF escaneado ou documento complexo). O original será preservado; a conversão editável ficará indisponível.', 'error');
                    }

                    // A escolha aparece imediatamente após a leitura. A análise por IA só
                    // começa depois que o usuário escolhe como deseja manter o documento.
                    if (ext !== 'docx') {
                        document.getElementById('documentModeFileName').textContent = file.name;
                        this._setPagesCompatibilityWarning(ext === 'pages');
                        document.getElementById('documentModeEditableBtn').disabled = !text;
                        document.getElementById('documentModeEditableBtn').classList.toggle('opacity-40', !text);
                        const modal = document.getElementById('documentModeModal');
                        modal.classList.remove('hidden');
                        modal.classList.add('flex');
                        return;
                    }

                    if (text) {
                        const isNewCard = !document.getElementById('sermonId').value;
                        if (isNewCard) {
                            // A leitura local e a análise formam uma única sequência de trabalho.
                            await this._analyzeSermonWithAIInternal(text);
                        } else this.showToast('Texto carregado no Bibliotecário Digital. Clique em "Analisar e Preencher Campos" se quiser atualizar a ficha.');
                    }
                }

                async choosePendingDocumentMode(mode) {
                    const hasComputerFile = Boolean(this.pendingUploadFile);
                    const hasDriveFile = Boolean(this.pendingLinkedDriveDocument);
                    if (!hasComputerFile && !hasDriveFile) return;
                    if (mode === 'editable' && !this.pendingUploadText.trim()) {
                        this.showToast('Não há texto extraível para criar uma cópia DOCX. O original continuará disponível para leitura.', 'error');
                        return;
                    }
                    this.pendingDocumentMode = mode === 'editable' ? 'editable' : 'read-only';
                    const modal = document.getElementById('documentModeModal');
                    modal.classList.add('hidden');
                    modal.classList.remove('flex');
                    this._setPagesCompatibilityWarning(false);

                    if (hasComputerFile) {
                        this._renderPendingUploadChip(mode === 'editable' ? '· original + DOCX editável' : '· original preservado');
                        if (this.pendingUploadText.trim()) {
                            const isNewCard = !document.getElementById('sermonId').value;
                            if (isNewCard) await this.analyzeSermonWithAI(this.pendingUploadText);
                            else this.showToast('Texto carregado no Bibliotecário Digital. Clique em "Analisar e Preencher Campos" se quiser atualizar a ficha.');
                        }
                    }
                    if (hasDriveFile) {
                        const linked = this.pendingLinkedDriveDocument;
                        if (mode === 'editable') {
                            this.showToast('Cópia editável selecionada. O DOCX será criado no Google Drive ao salvar a ficha.');
                        } else {
                            this.showToast('Original do Drive vinculado; nenhuma cópia editável será criada.');
                        }
                        if (linked.autoAnalyze && linked.text.trim()) await this.analyzeSermonWithAI(linked.text);
                        else if (!linked.text.trim()) this.showToast('Original vinculado. Não foi possível extrair texto para análise ou conversão; o arquivo original permanece preservado.');
                        else this.showToast(`Texto de "${linked.name}" carregado no Bibliotecário Digital!`);
                    }
                }

                async cancelPendingDocumentChoice() {
                    const modal = document.getElementById('documentModeModal');
                    modal.classList.add('hidden');
                    modal.classList.remove('flex');
                    this._setPagesCompatibilityWarning(false);
                    if (this.pendingLinkedDriveDocument) {
                        // Cancelar a escolha para um arquivo já existente equivale a manter somente o original.
                        const linked = this.pendingLinkedDriveDocument;
                        this.pendingDocumentMode = 'read-only';
                        if (linked.autoAnalyze && linked.text.trim()) await this.analyzeSermonWithAI(linked.text);
                        else if (!linked.text.trim()) this.showToast('Original mantido. O arquivo não possui texto extraível para análise.');
                        else this.showToast('Arquivo do Drive mantido como somente leitura.');
                        return;
                    }
                    this.clearPendingUpload();
                }

                async _uploadBlobToDrive(file, folderId, accessToken) {
                    const ext = (file.name.split('.').pop() || '').toLowerCase();
                    const mimeByExt = {
                        pdf: 'application/pdf',
                        docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
                        txt: 'text/plain', md: 'text/markdown', rtf: 'application/rtf',
                        odt: 'application/vnd.oasis.opendocument.text',
                        pages: 'application/vnd.apple.pages'
                    };
                    // Alguns navegadores classificam arquivos .pages como ZIP ou octet-stream.
                    // Forçamos o MIME Apple Pages para preservar a identificação no Google Drive.
                    const mime = ext === 'pages' ? mimeByExt.pages : (file.type || mimeByExt[ext] || 'application/octet-stream');
                    const boundary = 'estante_' + Date.now().toString(36) + Math.random().toString(36).slice(2);
                    const metadata = { name: file.name, parents: [folderId] };
                    const body = new Blob([
                        `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(metadata)}\r\n`,
                        `--${boundary}\r\nContent-Type: ${mime}\r\n\r\n`, file,
                        `\r\n--${boundary}--`
                    ]);
                    const res = await this._fetchWithTimeout('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,webViewLink,mimeType', {
                        method: 'POST',
                        headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': `multipart/related; boundary=${boundary}` },
                        body
                    });
                    if (!res.ok) {
                        const errText = await res.text();
                        throw new Error(`Falha ao enviar o arquivo ao Drive (${res.status}): ${errText.slice(0, 160)}`);
                    }
                    const data = await res.json();
                    return { id: data.id, name: data.name || file.name, mimeType: data.mimeType || mime,
                        url: data.webViewLink || `https://drive.google.com/file/d/${data.id}/view` };
                }

                async _createEditableDocx(originalFile, text) {
                    await this._loadExternalScript('https://unpkg.com/docx@8.5.0/build/index.umd.js');
                    const lib = window.docx;
                    if (!lib?.Document || !lib?.Packer) throw new Error('Biblioteca DOCX indisponível.');
                    const paragraphs = text.split(/\r?\n/).map(line => new lib.Paragraph({ children: [new lib.TextRun(line || ' ')] }));
                    const doc = new lib.Document({ sections: [{ children: paragraphs.length ? paragraphs : [new lib.Paragraph(' ')] }] });
                    const blob = await lib.Packer.toBlob(doc);
                    const base = originalFile.name.replace(/\.[^.]+$/, '');
                    return new File([blob], `${base} - cópia editável.docx`, {
                        type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
                    });
                }

                async _uploadPendingFileToDrive() {
                    const file = this.pendingUploadFile;
                    if (!file) return null;
                    const accessToken = await this.requestDriveAccessToken();
                    const folderId = await this._getOrCreatePreacherFolder(accessToken);
                    const original = await this._uploadBlobToDrive(file, folderId, accessToken);
                    const result = {
                        driveUrl: original.url,
                        driveFileId: original.id,
                        driveFolderId: folderId,
                        originalFileName: original.name,
                        originalMimeType: original.mimeType,
                        originalExtension: (file.name.split('.').pop() || '').toLowerCase(),
                        readerRequired: ['rtf', 'odt', 'txt', 'md', 'pages'].includes((file.name.split('.').pop() || '').toLowerCase()),
                        editableFileId: '', editableDriveUrl: '', editableFileName: '',
                        editableStale: false, editableCreatedAt: ''
                    };
                    if (this.pendingDocumentMode === 'editable') {
                        try {
                            const editableFile = await this._createEditableDocx(file, this.pendingUploadText);
                            const editable = await this._uploadBlobToDrive(editableFile, folderId, accessToken);
                            result.editableFileId = editable.id;
                            result.editableDriveUrl = editable.url;
                            result.editableFileName = editable.name;
                            result.editableCreatedAt = new Date().toISOString();
                        } catch (conversionError) {
                            console.error('Falha ao gerar DOCX editável:', conversionError);
                            this.showToast(`O original foi enviado e está preservado. A cópia DOCX não foi concluída: ${conversionError.message || 'falha na integração'}. A ficha poderá ser salva sem a cópia.`, 'error');
                        }
                    }
                    return result;
                }

                closeFormModal() {
                    this.clearPendingUpload();
                    this.pendingLinkedDriveDocument = null;
                    const choiceModal = document.getElementById('documentModeModal');
                    choiceModal?.classList.add('hidden'); choiceModal?.classList.remove('flex');
                    this._setPagesCompatibilityWarning(false);
                    const modal = document.getElementById('formModal');
                    modal.classList.add('hidden');
                    modal.classList.remove('flex');
                }

                addSuggestedTag(tag) {
                    const input = document.getElementById('tagsInput');
                    const current = input.value.split(',').map(t => t.trim()).filter(Boolean);
                    // O tema clicado vira o principal (define a cor da lombada)
                    const others = current.filter(t => t.toLowerCase() !== tag.toLowerCase());
                    input.value = [tag, ...others].join(', ');
                    input.focus();
                }

                toggleApiKeyPanel() {
                    const panel = document.getElementById('apiKeyConfigPanel');
                    const savedKey = localStorage.getItem(GEMINI_API_KEY_STORAGE) || '';
                    document.getElementById('geminiApiKeyInput').value = savedKey;
                    panel.classList.toggle('hidden');
                }

                saveGeminiApiKey() {
                    const key = document.getElementById('geminiApiKeyInput').value.trim();
                    if (!key) {
                        this.showToast('Cole uma chave API válida do Gemini.', 'error');
                        return;
                    }
                    localStorage.setItem(GEMINI_API_KEY_STORAGE, key);
                    this._refreshApiKeyUI();
                    document.getElementById('apiKeyConfigPanel').classList.add('hidden');
                    this.showToast('Chave API do Gemini salva neste navegador!');
                }

                clearGeminiApiKey() {
                    localStorage.removeItem(GEMINI_API_KEY_STORAGE);
                    document.getElementById('geminiApiKeyInput').value = '';
                    this._refreshApiKeyUI();
                    this.showToast('Chave removida. Usando analisador local inteligente.');
                }

                _refreshApiKeyUI() {
                    const hasKey = Boolean(localStorage.getItem(GEMINI_API_KEY_STORAGE));
                    const label = document.getElementById('apiKeyStatusLabel');
                    label.textContent = hasKey ? 'Gemini API Ativa' : 'Configurar Chave API';
                }

                handleAiFileUpload(event) {
                    const file = event.target.files[0];
                    if (!file) return;

                    const reader = new FileReader();
                    reader.onload = (e) => {
                        document.getElementById('aiRawSermonInput').value = e.target.result || '';
                        this.showToast(`Arquivo "${file.name}" carregado para análise.`);
                    };
                    reader.readAsText(file);
                    event.target.value = '';
                }

                async analyzeSermonWithAI(overrideText = null) {
                    return this._withBusyOperation('ai-catalog', 'A IA está lendo o sermão...', () => this._analyzeSermonWithAIInternal(overrideText));
                }

                async _analyzeSermonWithAIInternal(overrideText = null) {
                    const rawText = (overrideText !== null ? overrideText : document.getElementById('aiRawSermonInput').value).trim();
                    if (!rawText) {
                        this.showToast('Cole o texto/esboço, leia do Drive ou carregue um arquivo .txt/.md ou documento Pages.', 'error');
                        return;
                    }

                    const btn = document.getElementById('analyzeWithAiBtn');
                    const icon = document.getElementById('analyzeBtnIcon');
                    const textEl = document.getElementById('analyzeBtnText');

                    btn.disabled = true;
                    this._setBusy('A IA está lendo o sermão. Aguarde...');
                    icon.className = 'fa-solid fa-circle-notch fa-spin';
                    textEl.textContent = 'Catalogando...';

                    // Garante que o navegador pinte o overlay antes de iniciar
                    // a análise (especialmente importante no catalogador local síncrono).
                    await new Promise(resolve => requestAnimationFrame(() => resolve()));

                    try {
                        const apiKey = localStorage.getItem(GEMINI_API_KEY_STORAGE);
                        const result = apiKey
                            ? await this._callGeminiCataloger(apiKey, rawText)
                            : this._heuristicLocalCataloger(rawText);

                        if (result.title) document.getElementById('titleInput').value = result.title;
                        if (result.scripture) document.getElementById('scriptureInput').value = result.scripture;
                        if (result.series) document.getElementById('seriesInput').value = result.series;
                        if (Array.isArray(result.tags) && result.tags.length > 0) {
                            document.getElementById('tagsInput').value = result.tags.join(', ');
                        }
                        if (result.summary) document.getElementById('summaryInput').value = result.summary;

                        this.showToast(
                            apiKey
                                ? 'Campos preenchidos com Gemini (gemini-3.8-flash). Revise e salve!'
                                : 'Sem chave do Gemini: temas estimados por palavras-chave. Revise antes de salvar.'
                        );
                    } catch (error) {
                        console.error('Erro na catalogação com IA:', error);
                        const fallback = this._heuristicLocalCataloger(rawText);
                        if (fallback.title) document.getElementById('titleInput').value = fallback.title;
                        if (fallback.scripture) document.getElementById('scriptureInput').value = fallback.scripture;
                        if (fallback.series) document.getElementById('seriesInput').value = fallback.series;
                        if (fallback.tags.length) document.getElementById('tagsInput').value = fallback.tags.join(', ');
                        if (fallback.summary) document.getElementById('summaryInput').value = fallback.summary;
                        this.showToast(`Falha no Gemini (${error.message}); temas estimados por palavras-chave. Revise antes de salvar.`, 'error');
                    } finally {
                        this._setBusy(null);
                        btn.disabled = false;
                        icon.className = 'fa-solid fa-sparkles';
                        textEl.textContent = 'Analisar e Preencher Campos';
                    }
                }

                // Tela esmaecida com indicador; bloqueia cliques enquanto há processamento
                _renderBusyOverlay(message) {
                    let overlay = document.getElementById('busyOverlay');
                    if (!message) { overlay?.remove(); return; }
                    if (!overlay) {
                        overlay = document.createElement('div');
                        overlay.id = 'busyOverlay';
                        overlay.setAttribute('role', 'status');
                        overlay.setAttribute('aria-live', 'polite');
                        overlay.style.cssText = 'position:fixed;inset:0;z-index:2147483647;background:rgba(0,0,0,.62);display:flex;flex-direction:column;align-items:center;justify-content:center;gap:18px;color:#fff;font-weight:600;text-align:center;padding:24px;backdrop-filter:blur(3px)';
                        overlay.innerHTML = '<div style="width:48px;height:48px;border:4px solid rgba(255,255,255,.3);border-top-color:#fff;border-radius:50%;animation:busyOverlaySpin .8s linear infinite"></div><p style="margin:0;font-size:15px;line-height:1.5"></p>';
                        if (!document.getElementById('busyOverlayStyles')) {
                            const style = document.createElement('style'); style.id = 'busyOverlayStyles';
                            style.textContent = '@keyframes busyOverlaySpin{to{transform:rotate(360deg)}}'; document.head.appendChild(style);
                        }
                        document.body.appendChild(overlay);
                    }
                    overlay.querySelector('p').textContent = message;
                }

                _setBusy(message) {
                    this._legacyBusyMessage = message || null;
                    const active = [...(this._activeBusyOperations?.values() || [])];
                    this._renderBusyOverlay(this._legacyBusyMessage || active.at(-1)?.message || null);
                }

                _beginBusyOperation(key, message) {
                    if (!this._activeBusyOperations) this._activeBusyOperations = new Map();
                    if (this._activeBusyOperations.has(key) || this._activeBusyOperations.size > 0 || this._legacyBusyMessage) {
                        this.showToast('Outra operação está em andamento. Aguarde a conclusão antes de iniciar esta ação.', 'error');
                        return false;
                    }
                    this._activeBusyOperations.set(key, { message, startedAt: Date.now() });
                    this._renderBusyOverlay(message);
                    return true;
                }

                _endBusyOperation(key) {
                    this._activeBusyOperations?.delete(key);
                    const active = [...(this._activeBusyOperations?.values() || [])];
                    this._renderBusyOverlay(this._legacyBusyMessage || active.at(-1)?.message || null);
                }

                async _withBusyOperation(key, message, task) {
                    if (!this._beginBusyOperation(key, message)) return;
                    try { return await task(); }
                    finally { this._endBusyOperation(key); }
                }

                _prepareTextForCataloging(text) {
                    const clean = String(text || '').replace(/\r/g, '').trim();
                    const limit = 30000;
                    if (clean.length <= limit) return clean;
                    // Para documentos longos, envia amostras do início, meio e conclusão.
                    const chunk = Math.floor(limit / 3);
                    const middleStart = Math.max(0, Math.floor(clean.length / 2) - Math.floor(chunk / 2));
                    return [
                        '=== INÍCIO DO DOCUMENTO ===\n' + clean.slice(0, chunk),
                        '=== DESENVOLVIMENTO (TRECHO CENTRAL) ===\n' + clean.slice(middleStart, middleStart + chunk),
                        '=== FINAL E CONCLUSÃO DO DOCUMENTO ===\n' + clean.slice(-chunk)
                    ].join('\n\n[...trecho intermediário omitido para respeitar o limite...]\n\n');
                }

                async _callGeminiCataloger(apiKey, sermonText) {
                    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/gemini-3.8-flash:generateContent?key=${encodeURIComponent(apiKey)}`;

                    const payload = {
                        systemInstruction: {
                            parts: [{
                                text: `Você é um editor teológico e bibliotecário homilético experiente, especializado em compreender sermões cristãos em português. Interprete a mensagem como um todo, não apenas palavras frequentes. IDENTIFIQUE a tese central que o pregador deseja comunicar, considerando desenvolvimento, argumentos, texto bíblico e aplicação. Não confunda o texto bíblico citado com o tema do sermão. TAGS: gere de 2 a 5 temas específicos, curtos e úteis para uma biblioteca pesquisável. A primeira tag deve ser o assunto dominante e mais específico. Prefira conceitos concretos (ex.: perdão e reconciliação, ansiedade e confiança em Deus, mordomia financeira, perseverança no sofrimento, identidade em Cristo). Evite categorias amplas como Fé, Graça, Bíblia, Vida Cristã, Deus ou Palavra, salvo quando forem realmente o foco específico. Não use palavras-chave só porque aparecem muitas vezes; considere a função delas no argumento. RESUMO: escreva uma síntese original de 2 a 4 frases (aprox. 45 a 80 palavras), em português claro. Explique a ideia central, como o sermão a desenvolve e qual implicação/aplicação apresenta. Não copie frases do documento, não reproduza os primeiros parágrafos, não faça lista de tópicos e não invente argumentos ausentes. O resumo deve permitir que alguém entenda a mensagem sem ler o sermão. Se o material for apenas um esboço curto, seja proporcional e não invente conteúdo. TÍTULO: proponha um título fiel ao foco, sem sensacionalismo. REFERÊNCIA: extraia apenas referências explicitamente presentes.`
                            }]
                        },
                        contents: [{
                            role: 'user',
                            parts: [{
                                text: `Leia o material abaixo considerando início, desenvolvimento e conclusão. Retorne JSON com title, scripture, series, tags (2 a 5 temas específicos; primeira tag = tema principal) e summary (síntese autoral de 2 a 4 frases, aproximadamente 45 a 80 palavras). Não transforme as primeiras linhas em resumo.\n\nTEXTO DO SERMÃO:\n${this._prepareTextForCataloging(sermonText)}`
                            }]
                        }],
                        generationConfig: {
                            responseMimeType: 'application/json',
                            responseSchema: {
                                type: 'OBJECT',
                                properties: {
                                    title: { type: 'STRING' },
                                    scripture: { type: 'STRING' },
                                    series: { type: 'STRING' },
                                    tags: { type: 'ARRAY', items: { type: 'STRING' } },
                                    summary: { type: 'STRING' }
                                },
                                required: ['title', 'scripture', 'tags', 'summary']
                            }
                        }
                    };

                    const res = await this._fetchWithTimeout(endpoint, {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify(payload),
                        signal: AbortSignal.timeout(90000)
                    });

                    if (!res.ok) {
                        throw new Error(`HTTP ${res.status}`);
                    }

                    const data = await res.json();
                    const rawJson = data?.candidates?.[0]?.content?.parts?.[0]?.text;
                    if (!rawJson) {
                        throw new Error('Resposta vazia do Gemini');
                    }
                    return JSON.parse(rawJson);
                }

                _heuristicLocalCataloger(text) {
                    const lines = text.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
                    const title = (lines[0] || 'Sermão sem Título').replace(/^#+\s*/, '').slice(0, 90);

                    const scriptureRegex = /\b(?:1|2|3)?\s?(?:Gênesis|Gn|Êxodo|Ex|Levítico|Lv|Números|Nm|Deuteronômio|Dt|Josué|Js|Juízes|Jz|Rute|Rt|Samuel|Sm|Reis|Rs|Crônicas|Cr|Esdras|Ed|Neemias|Ne|Ester|Et|Jó|Salmos|Sl|Provérbios|Pv|Eclesiastes|Ec|Cantares|Ct|Isaías|Is|Jeremias|Jr|Lamentações|Lm|Ezequiel|Ez|Daniel|Dn|Oséias|Os|Joel|Jl|Amós|Am|Obadias|Ob|Jonas|Jn|Miquéias|Mq|Naum|Na|Habacuque|Hc|Sofonias|Sf|Ageu|Ag|Zacarias|Zc|Malaquias|Ml|Mateus|Mt|Marcos|Mc|Lucas|Lc|João|Jo|Atos|At|Romanos|Rm|Coríntios|Co|Gálatas|Gl|Efésios|Ef|Filipenses|Fp|Colossenses|Cl|Tessalonicenses|Ts|Timóteo|Tm|Tito|Tt|Filemom|Fm|Hebreus|Hb|Tiago|Tg|Pedro|Pe|Judas|Jd|Apocalipse|Ap)\s+\d+(?::\d+(?:-\d+)?)?/i;
                    const scriptureMatch = text.match(scriptureRegex);
                    const scripture = scriptureMatch ? scriptureMatch[0].trim() : '';

                    const seriesMatch = text.match(/série\s*[:\-]\s*(.+)/i);
                    const series = seriesMatch ? seriesMatch[1].trim().slice(0, 60) : '';

                    const themeKeywords = [
                        { term: 'Salvação', words: ['salvação', 'salvo', 'salvos', 'salvador', 'redenção'] },
                        { term: 'Santidade', words: ['santidade', 'santificação', 'santo', 'pureza'] },
                        { term: 'Arrependimento', words: ['arrependimento', 'arrepender', 'conversão', 'confissão'] },
                        { term: 'Adoração', words: ['adoração', 'adorar', 'louvor', 'louvar'] },
                        { term: 'Sofrimento', words: ['sofrimento', 'aflição', 'tribulação', 'provação', 'dor'] },
                        { term: 'Amor', words: ['amor', 'amar', 'amai'] },
                        { term: 'Graça', words: ['graça', 'favor', 'perdão', 'justificação', 'misericórdia'] },
                        { term: 'Fé', words: ['fé', 'confiança', 'crer', 'creia'] },
                        { term: 'Oração', words: ['oração', 'orar', 'intercessão', 'clamor'] },
                        { term: 'Família', words: ['família', 'casamento', 'filhos', 'pais', 'lar'] },
                        { term: 'Missões', words: ['missão', 'missões', 'evangelho', 'testemunho', 'nações'] },
                        { term: 'Liderança', words: ['liderança', 'servo', 'pastor', 'cuidar', 'discipulado'] },
                        { term: 'Esperança', words: ['esperança', 'promessa', 'futuro', 'eterno', 'reino'] }
                    ];

                    const lowerText = text.normalize('NFC').toLowerCase();
                    // Conta só palavras inteiras e ordena pelo tema mais presente no texto
                    const countWord = w => (lowerText.match(new RegExp(`(?<!\\p{L})${w}(?!\\p{L})`, 'gu')) || []).length;
                    const scored = themeKeywords
                        .map(k => ({ term: k.term, score: k.words.reduce((n, w) => n + countWord(w), 0) }))
                        .filter(k => k.score > 0)
                        .sort((a, b) => b.score - a.score);
                    // Descarta menções de passagem: exige ao menos 1/3 da pontuação do tema principal
                    const detectedTags = scored
                        .filter(k => k.score >= scored[0].score / 3)
                        .map(k => k.term)
                        .slice(0, 3);

                    if (detectedTags.length === 0) detectedTags.push('Palavra');

                    // Fallback local: seleciona frases representativas do corpo, não uma cópia da abertura.
                    const sentenceCandidates = text.replace(/\r/g, ' ')
                        .split(/(?<=[.!?])\s+|\n+/)
                        .map(v => v.replace(/^[-*#\d.)\s]+/, '').trim())
                        .filter(v => v.length >= 45 && v.length <= 420);
                    const stop = new Set(['este','essa','isso','para','como','mais','sobre','quando','porque','também','muito','nosso','nossa','você','vocês','então','assim','onde','será','pela','pelos','pelas','entre','deste','dessa','aquele','aquela','com','uma','por','dos','das','não','são','tem','seus','suas']);
                    const tokens = v => (v.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').match(/[a-z]{4,}/g) || []).filter(w => !stop.has(w));
                    const freq = new Map();
                    sentenceCandidates.forEach(sentence => tokens(sentence).forEach(word => freq.set(word, (freq.get(word) || 0) + 1)));
                    const scoredSentences = sentenceCandidates.map((sentence, index) => {
                        const words = tokens(sentence);
                        const score = words.reduce((sum, word) => sum + (freq.get(word) || 0), 0) / Math.max(words.length, 1);
                        return { sentence, index, score };
                    });
                    const chosen = scoredSentences.filter(item => item.index > 0)
                        .sort((a, b) => b.score - a.score).slice(0, 2)
                        .sort((a, b) => a.index - b.index).map(item => item.sentence);
                    const summary = chosen.join(' ').slice(0, 520).trim() || 'Resumo não gerado automaticamente. Revise o conteúdo e escreva uma síntese da ideia central.';

                    return {
                        title,
                        scripture,
                        series,
                        tags: detectedTags,
                        summary
                    };
                }

                async handleFormSubmit(event) {
                    event.preventDefault();
                    return this._withBusyOperation('sermon-save', 'Salvando o sermão e preparando os documentos...', () => this._handleFormSubmitInternal(event));
                }

                async _handleFormSubmitInternal(event) {
                    event.preventDefault();
                    const btn = document.getElementById('saveSermonSubmitBtn');
                    btn.disabled = true;
                    this._setBusy('Salvando o sermão e preparando os documentos. Aguarde...');

                    const id = document.getElementById('sermonId').value || null;
                    const tags = document.getElementById('tagsInput').value
                        .split(',')
                        .map(t => t.trim())
                        .filter(Boolean);

                    const driveUrl = document.getElementById('driveUrlInput').value.trim();
                    const driveFileId = document.getElementById('driveFileIdInput').value.trim() || this._extractDriveFileId(driveUrl);
                    const driveFolderId = document.getElementById('driveFolderIdInput').value.trim();

                    const payload = {
                        id,
                        title: document.getElementById('titleInput').value.trim(),
                        scripture: document.getElementById('scriptureInput').value.trim(),
                        series: document.getElementById('seriesInput').value.trim(),
                        status: document.getElementById('statusInput').value,
                        tags,
                        driveUrl,
                        driveFileId,
                        driveFolderId,
                        summary: document.getElementById('summaryInput').value.trim()
                    };

                    const hadPendingUpload = Boolean(this.pendingUploadFile);
                    try {
                        // Se há arquivo escolhido do computador, envia uma cópia ao Drive antes de salvar a ficha
                        if (this.pendingUploadFile) {
                            this._setBusy('Enviando o documento original ao Google Drive...');
                            const uploaded = await this._uploadPendingFileToDrive();
                            if (uploaded) {
                                payload.driveUrl = uploaded.driveUrl;
                                payload.driveFileId = uploaded.driveFileId;
                                payload.driveFolderId = uploaded.driveFolderId;
                                payload.originalFileName = uploaded.originalFileName || '';
                                payload.originalMimeType = uploaded.originalMimeType || '';
                                payload.originalExtension = uploaded.originalExtension || '';
                                payload.readerRequired = Boolean(uploaded.readerRequired);
                                const previousSermon = id ? this.repo.getById(id) : null;
                                payload.editableFileId = uploaded.editableFileId || previousSermon?.editableFileId || '';
                                payload.editableDriveUrl = uploaded.editableDriveUrl || previousSermon?.editableDriveUrl || '';
                                payload.editableFileName = uploaded.editableFileName || previousSermon?.editableFileName || '';
                                payload.editableStale = uploaded.editableFileId ? false : Boolean(previousSermon?.editableFileId || uploaded.editableStale);
                                payload.editableCreatedAt = uploaded.editableCreatedAt || previousSermon?.editableCreatedAt || '';
                                // Já está no Drive: guarda o vínculo na ficha para uma nova tentativa não duplicar o arquivo
                                document.getElementById('driveUrlInput').value = uploaded.driveUrl;
                                document.getElementById('driveFileIdInput').value = uploaded.driveFileId;
                                document.getElementById('driveFolderIdInput').value = uploaded.driveFolderId;
                                this.clearPendingUpload();
                            }
                        }

                        // Para arquivos escolhidos no Drive, o original já existe e permanece intacto.
                        // Se o usuário pediu edição, criamos apenas um DOCX derivado separado.
                        if (!hadPendingUpload && this.pendingLinkedDriveDocument) {
                            const linked = this.pendingLinkedDriveDocument;
                            this._setBusy(this.pendingDocumentMode === 'editable' ? 'Preparando a cópia editável e vinculando o original...' : 'Vinculando o documento original...');
                            const previousSermon = id ? this.repo.getById(id) : null;
                            const sameOriginal = previousSermon?.driveFileId === linked.fileId;
                            payload.driveFileId = linked.fileId;
                            payload.driveUrl = document.getElementById('driveUrlInput').value.trim() || `https://drive.google.com/file/d/${linked.fileId}/view`;
                            payload.originalFileName = linked.name || '';
                            payload.originalMimeType = linked.mimeType || '';
                            payload.originalExtension = linked.extension || '';
                            payload.readerRequired = ['rtf', 'odt', 'txt', 'md', 'pages'].includes(linked.extension);
                            payload.editableFileId = sameOriginal ? (previousSermon.editableFileId || '') : '';
                            payload.editableDriveUrl = sameOriginal ? (previousSermon.editableDriveUrl || '') : '';
                            payload.editableFileName = sameOriginal ? (previousSermon.editableFileName || '') : '';
                            payload.editableStale = sameOriginal ? Boolean(previousSermon.editableStale) : false;
                            payload.editableCreatedAt = sameOriginal ? (previousSermon.editableCreatedAt || '') : '';

                            if (this.pendingDocumentMode === 'editable') {
                                try {
                                    // Mantém o resultado em memória até a gravação Firestore concluir;
                                    // se houver falha ao salvar a ficha, uma nova tentativa não duplica o DOCX.
                                    let editable = linked.generatedEditable || null;
                                    if (!editable) {
                                        const token = await this.requestDriveAccessToken();
                                        const folderId = await this._getOrCreatePreacherFolder(token);
                                        const docxFile = await this._createEditableDocx({ name: linked.name }, linked.text);
                                        editable = await this._uploadBlobToDrive(docxFile, folderId, token);
                                        linked.generatedEditable = editable;
                                    }
                                    payload.editableFileId = editable.id;
                                    payload.editableDriveUrl = editable.url;
                                    payload.editableFileName = editable.name;
                                    payload.editableStale = false;
                                    payload.editableCreatedAt = linked.generatedEditableAt || (linked.generatedEditableAt = new Date().toISOString());
                                } catch (conversionError) {
                                    console.error('Falha ao gerar DOCX para arquivo já existente no Drive:', conversionError);
                                    this.showToast(`O original do Drive foi mantido. A cópia DOCX não foi concluída: ${conversionError.message || 'falha na integração'}. Você poderá tentar novamente.`, 'error');
                                }
                            }
                            this.pendingUploadText = '';
                        }

                        if (!hadPendingUpload && payload.driveFileId && this.linkedDriveFileMeta) {
                            Object.assign(payload, this.linkedDriveFileMeta);
                        } else if (!hadPendingUpload && payload.driveFileId && !payload.originalExtension) {
                            // Tenta identificar o formato do arquivo vinculado pelo Drive Picker ou por URL colada.
                            try {
                                const token = await this.requestDriveAccessToken();
                                const metaRes = await this._fetchWithTimeout(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(payload.driveFileId)}?fields=id,name,mimeType`, {
                                    headers: { Authorization: `Bearer ${token}` }
                                });
                                if (metaRes.ok) {
                                    const meta = await metaRes.json();
                                    const ext = (meta.name || '').split('.').pop().toLowerCase();
                                    payload.originalFileName = meta.name || '';
                                    payload.originalMimeType = meta.mimeType || '';
                                    payload.originalExtension = ext;
                                    payload.readerRequired = ['rtf', 'odt', 'txt', 'md', 'pages'].includes(ext);
                                }
                            } catch (metaError) {
                                console.warn('Não foi possível identificar os metadados do arquivo vinculado:', metaError);
                            }
                        }

                        this._setBusy('Gravando as informações do sermão na Estante...');
                        await this.repo.save(payload);
                        this._setBusy('Atualizando a biblioteca...');
                        this.pendingLinkedDriveDocument = null;
                        this.closeFormModal();
                        this.renderAll();

                        if (id && this.state.activeSermonId === id) {
                            this.openDetailModal(id);
                        }

                        this.showToast(id ? 'Sermão atualizado!' : 'Sermão salvo na estante!');
                    } catch (error) {
                        console.error('Erro ao salvar sermão:', error);
                        if (this.pendingUploadFile && /Drive|Token|token|popup|consent/i.test(error.message || '')) {
                            this.showToast(error.message || 'Não foi possível enviar o arquivo ao Drive. A ficha não foi salva; tente novamente.', 'error');
                            return;
                        }
                        if (error.code === 'permission-denied') {
                            document.getElementById('firestoreRulesBanner').classList.remove('hidden');
                        }
                        this.showToast('Erro ao salvar sermão. Verifique sua conexão e permissões.', 'error');
                    } finally {
                        btn.disabled = false;
                        this._setBusy(null);
                    }
                }

                /* =============================================================
                   MODAL 2: DETALHES E HISTÓRICO DE PREGAÇÕES
                ============================================================= */
                openDetailModal(sermonId) {
                    const sermon = this.repo.getById(sermonId);
                    if (!sermon) return;

                    this.state.activeSermonId = sermon.id;
                    const color = this.getThemeColor(sermon.tags);

                    const detailBanner = document.getElementById('detailTopBanner');
                    detailBanner.className = 'h-3 w-full';
                    detailBanner.style.backgroundColor = color.bg;
                    document.getElementById('detailScripture').textContent = sermon.scripture || 'Texto Livre';
                    document.getElementById('detailSeries').textContent = sermon.series ? `Série: ${sermon.series}` : '';
                    document.getElementById('detailStatusBadge').innerHTML = this.getStatusBadgeHTML(sermon.status);
                    document.getElementById('detailTitle').textContent = sermon.title;
                    document.getElementById('detailSummary').textContent = sermon.summary || 'Nenhum resumo cadastrado para este sermão.';

                    document.getElementById('detailTags').innerHTML = (sermon.tags || []).length > 0
                        ? sermon.tags.map(t => `<span class="text-xs font-medium px-2.5 py-1 rounded-lg bg-parchment-200/80 text-parchment-900">${this.escapeHtml(t)}</span>`).join('')
                        : `<span class="text-xs text-parchment-800/50 italic">Sem temas cadastrados</span>`;

                    const driveContainer = document.getElementById('detailDriveContainer');
                    if (sermon.driveUrl) {
                        const needsReader = Boolean(sermon.readerRequired) || ['rtf', 'odt', 'txt', 'md', 'pages'].includes((sermon.originalExtension || '').toLowerCase());
                        const hasEditable = Boolean(sermon.editableFileId && sermon.editableDriveUrl);
                        driveContainer.innerHTML = `
                            <div class="flex flex-wrap items-center gap-2">
                                ${needsReader ? `<button type="button" onclick="app.openOriginalDocumentReader('${this.escapeHtml(sermon.id)}')" class="inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-semibold bg-wood-700 hover:bg-wood-800 text-white shadow-sm transition cursor-pointer"><i class="fa-solid fa-book-open"></i><span>Ler original na Estante</span></button>` : `<a href="${this.escapeHtml(sermon.driveUrl)}" target="_blank" rel="noopener noreferrer" onclick="return app.confirmOpenOriginal('${this.escapeHtml(sermon.id)}')" class="inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-semibold bg-wood-700 hover:bg-wood-800 text-white shadow-sm transition"><i class="fa-brands fa-google-drive"></i><span>Abrir original no Drive</span></a>`}
                                ${hasEditable ? `<a href="${this.escapeHtml(sermon.editableDriveUrl)}" target="_blank" rel="noopener noreferrer" class="inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-semibold bg-indigo-700 hover:bg-indigo-800 text-white shadow-sm transition"><i class="fa-solid fa-file-word"></i><span>Abrir cópia editável</span></a>` : ''}
                                <a href="${this.escapeHtml(sermon.driveUrl)}" target="_blank" rel="noopener noreferrer" class="text-[11px] text-wood-800 underline underline-offset-2">Ver no Google Drive</a>
                                <button type="button" onclick="app.prepareOriginalUpdate('${this.escapeHtml(sermon.id)}')" class="text-[11px] text-parchment-800 underline underline-offset-2 cursor-pointer">Atualizar documento</button>
                            </div>
                            ${hasEditable ? `<p class="mt-2 text-[11px] ${sermon.editableStale ? 'text-amber-800' : 'text-parchment-800/65'}">${sermon.editableStale ? 'Atenção: a cópia editável pode estar desatualizada em relação ao original.' : 'O DOCX é uma cópia independente. Alterações nele não modificam o original.'}</p>` : ''}
                        `;
                    } else {
                        driveContainer.innerHTML = `<span class="text-xs text-parchment-800/60 italic flex items-center gap-1.5"><i class="fa-brands fa-google-drive"></i> Nenhum documento vinculado</span>`;
                    }

                    document.getElementById('detailEditBtn').onclick = () => {
                        this.closeDetailModal();
                        this.openFormModal(sermon.id);
                    };

                    this.toggleDeleteConfirm(false);
                    document.getElementById('detailDeleteBtn').onclick = () => this.toggleDeleteConfirm(true);
                    document.getElementById('confirmDeleteKeepFilesBtn').onclick = () => this.deleteSermon(sermon.id, false);
                    document.getElementById('confirmDeleteDriveFilesBtn').onclick = () => this.deleteSermon(sermon.id, true);
                    document.getElementById('keepSermonAfterDeleteFailureBtn').onclick = () => this.toggleDeleteConfirm(false);
                    document.getElementById('deleteSermonDespiteDriveFailureBtn').onclick = () => this.deleteSermonRecordAfterDriveFailure(sermon.id);

                    document.getElementById('logDateInput').value = getLocalIsoDate();
                    document.getElementById('logLocationInput').value = '';
                    document.getElementById('logNotesInput').value = '';
                    this.togglePreachingForm(false);

                    this.renderPreachingHistory(sermon);

                    const modal = document.getElementById('detailModal');
                    modal.classList.remove('hidden');
                    modal.classList.add('flex');
                }

                _notifyPendingDocumentRecovery() {
                    const uid = this.state.currentUser?.uid || 'local';
                    if (this._lastRecoveryNoticeUser === uid) return;
                    this._lastRecoveryNoticeUser = uid;
                    try {
                        const key = `estante_doc_recovery_${uid}`;
                        const pending = JSON.parse(localStorage.getItem(key) || '{}');
                        const ids = Object.keys(pending || {});
                        if (ids.length) this.showToast(`Atenção: ${ids.length} atualização(ões) de documento aguardam conferência dos metadados. Verifique os arquivos no Drive antes de repetir essas operações.`, 'error');
                    } catch (error) { console.warn('Não foi possível verificar operações documentais pendentes:', error); }
                }

                _storeDocumentRecovery(sermonId, data) {
                    try {
                        const key = `estante_doc_recovery_${this.state.currentUser?.uid || 'local'}`;
                        const current = JSON.parse(localStorage.getItem(key) || '{}');
                        current[sermonId] = { ...data, recordedAt: new Date().toISOString() };
                        localStorage.setItem(key, JSON.stringify(current));
                    } catch (error) { console.warn('Não foi possível guardar o registro local de recuperação:', error); }
                }

                _clearDocumentRecovery(sermonId) {
                    try {
                        const key = `estante_doc_recovery_${this.state.currentUser?.uid || 'local'}`;
                        const current = JSON.parse(localStorage.getItem(key) || '{}');
                        delete current[sermonId]; localStorage.setItem(key, JSON.stringify(current));
                    } catch (error) { console.warn('Não foi possível limpar o registro local de recuperação:', error); }
                }

                prepareOriginalUpdate(sermonId) {
                    const sermon = this.repo.getById(sermonId);
                    if (!sermon?.driveFileId) return this.showToast('Este sermão não possui um arquivo original para atualizar.', 'error');
                    this.pendingOriginalUpdate = { sermonId, sermon };
                    const input = document.getElementById('documentUpdateInput');
                    input.value = '';
                    input.click();
                }

                async handleOriginalUpdateSelected(event) {
                    return this._withBusyOperation('original-update', 'Atualizando o documento original...', () => this._handleOriginalUpdateSelectedInternal(event));
                }

                async _handleOriginalUpdateSelectedInternal(event) {
                    const file = event.target.files[0];
                    event.target.value = '';
                    if (!file || !this.pendingOriginalUpdate) return;
                    const { sermonId, sermon } = this.pendingOriginalUpdate;
                    const ext = (file.name.split('.').pop() || '').toLowerCase();
                    const oldExt = (sermon.originalExtension || (sermon.originalFileName || '').split('.').pop() || '').toLowerCase();
                    if (!['docx', 'pdf', 'txt', 'md', 'rtf', 'odt', 'pages'].includes(ext)) return this.showToast('Formato não suportado para atualização.', 'error');
                    if (ext !== oldExt) return this.showToast(`Para preservar o vínculo do Drive, envie um arquivo com a mesma extensão do original (.${oldExt}).`, 'error');
                    if (file.size > 25 * 1024 * 1024) return this.showToast('Arquivo muito grande (limite de 25 MB).', 'error');

                    let text = '';
                    this._setBusy('Lendo o novo documento...');
                    try { text = (await this._extractTextFromFile(file)).trim(); }
                    catch (error) { console.error('Falha ao ler novo original:', error); }
                    this._setBusy(null);

                    try {
                        const token = await this.requestDriveAccessToken();
                        const mimeByExt = { pdf: 'application/pdf', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', txt: 'text/plain', md: 'text/markdown', rtf: 'application/rtf', odt: 'application/vnd.oasis.opendocument.text', pages: 'application/vnd.apple.pages' };
                        const mime = file.type || mimeByExt[ext] || 'application/octet-stream';
                        const res = await this._fetchWithTimeout(`https://www.googleapis.com/upload/drive/v3/files/${encodeURIComponent(sermon.driveFileId)}?uploadType=media`, {
                            method: 'PATCH', headers: { Authorization: `Bearer ${token}`, 'Content-Type': mime }, body: file
                        });
                        if (!res.ok) {
                            const details = await res.text();
                            throw new Error(`Não foi possível atualizar o arquivo original (${res.status}): ${details.slice(0, 140)}`);
                        }
                        const renameRes = await this._fetchWithTimeout(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(sermon.driveFileId)}`, {
                            method: 'PATCH', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
                            body: JSON.stringify({ name: file.name })
                        });
                        if (!renameRes.ok) console.warn('Conteúdo atualizado, mas o nome do arquivo no Drive não foi alterado.');
                        this._storeDocumentRecovery(sermonId, { status: 'original-updated-metadata-pending', fileName: file.name, mime, modifiedAt: new Date().toISOString(), hadEditableCopy: Boolean(sermon.editableFileId) });
                        this.pendingOriginalUpdate = { sermonId, sermon, file, text, mime };
                        document.getElementById('documentUpdateChoiceMessage').textContent = sermon.editableFileId
                            ? 'A versão original já foi substituída no Google Drive. Escolha se deseja substituir a cópia DOCX existente ou preservá-la, mesmo que fique divergente do original.'
                            : 'A versão original já foi substituída no Google Drive. Se desejar, a Estante pode criar agora uma cópia editável em DOCX a partir do novo documento.';
                        document.getElementById('regenerateEditableBtn').querySelector('strong').innerHTML = sermon.editableFileId
                            ? '<i class="fa-solid fa-arrows-rotate mr-2"></i>Gerar novamente a cópia DOCX'
                            : '<i class="fa-solid fa-file-word mr-2"></i>Gerar cópia editável DOCX';
                        document.getElementById('regenerateEditableBtn').disabled = !text;
                        document.getElementById('regenerateEditableBtn').classList.toggle('opacity-40', !text);
                        const modal = document.getElementById('documentUpdateChoiceModal');
                        modal.classList.remove('hidden'); modal.classList.add('flex');
                    } catch (error) {
                        console.error('Erro ao atualizar original:', error);
                        this.showToast(error.message || 'Não foi possível atualizar o documento original.', 'error');
                    }
                }

                async finishOriginalUpdate(choice) {
                    return this._withBusyOperation('finish-original-update', 'Finalizando a atualização documental...', () => this._finishOriginalUpdateInternal(choice));
                }

                async _finishOriginalUpdateInternal(choice) {
                    const pending = this.pendingOriginalUpdate;
                    if (!pending?.file) return;
                    const { sermonId, sermon, file, text, mime } = pending;
                    const modal = document.getElementById('documentUpdateChoiceModal');
                    modal.classList.add('hidden'); modal.classList.remove('flex');
                    const updated = {
                        ...sermon,
                        originalFileName: file.name,
                        originalMimeType: mime,
                        originalExtension: (file.name.split('.').pop() || '').toLowerCase(),
                        readerRequired: ['rtf', 'odt', 'txt', 'md', 'pages'].includes((file.name.split('.').pop() || '').toLowerCase()),
                        editableStale: Boolean(sermon.editableFileId && choice !== 'regenerate')
                    };
                    let conversionError = null;
                    if (choice === 'regenerate' && text.trim()) {
                        try {
                            const docxFile = await this._createEditableDocx(file, text);
                            const token = await this.requestDriveAccessToken();
                            const mimeDocx = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
                            if (sermon.editableFileId) {
                                const res = await this._fetchWithTimeout(`https://www.googleapis.com/upload/drive/v3/files/${encodeURIComponent(sermon.editableFileId)}?uploadType=media`, {
                                    method: 'PATCH', headers: { Authorization: `Bearer ${token}`, 'Content-Type': mimeDocx }, body: docxFile
                                });
                                if (!res.ok) throw new Error(`Não foi possível regenerar a cópia DOCX (${res.status}).`);
                            } else {
                                const folderId = sermon.driveFolderId || (await this._getOrCreatePreacherFolder(token));
                                const created = await this._uploadBlobToDrive(docxFile, folderId, token);
                                updated.editableFileId = created.id;
                                updated.editableDriveUrl = created.url;
                                updated.editableFileName = created.name;
                                updated.driveFolderId = folderId;
                            }
                            updated.editableStale = false;
                            updated.editableCreatedAt = new Date().toISOString();
                        } catch (error) {
                            conversionError = error;
                            updated.editableStale = Boolean(sermon.editableFileId);
                        }
                    }
                    try {
                        this._storeDocumentRecovery(sermonId, { status: 'drive-updated-firestore-pending', fileName: file.name, mime, pendingMetadata: updated, hadEditableCopy: Boolean(sermon.editableFileId) });
                        await this.repo.save(updated);
                        this._clearDocumentRecovery(sermonId);
                        this.pendingOriginalUpdate = null;
                        this.renderAll();
                        this.openDetailModal(sermonId);
                        if (conversionError) {
                            this.showToast(`Original atualizado, mas a cópia DOCX não foi atualizada: ${conversionError.message}`, 'error');
                        } else if (choice === 'regenerate' && (updated.editableFileId || sermon.editableFileId)) {
                            this.showToast(sermon.editableFileId ? 'Original atualizado e cópia DOCX regenerada.' : 'Original atualizado e nova cópia DOCX criada.');
                        } else if (sermon.editableFileId) {
                            this.showToast('Original atualizado. A cópia editável foi preservada e marcada como possivelmente desatualizada.');
                        } else {
                            this.showToast('Documento original atualizado.');
                        }
                    } catch (error) {
                        console.error('Erro ao salvar metadados da atualização documental:', error);
                        this.showToast('O arquivo original foi atualizado no Drive, mas a ficha não foi sincronizada. Um registro local de recuperação foi preservado; não repita a atualização antes de conferir o Drive.', 'error');
                    }
                }

                confirmOpenOriginal(sermonId) {
                    const sermon = this.repo.getById(sermonId);
                    if (!sermon?.editableFileId) return true;
                    return window.confirm('Este é o arquivo original. Caso tenha realizado alterações na versão editável (DOCX), elas não estarão presentes neste documento. O original permanece preservado e não é atualizado automaticamente pelas alterações feitas na cópia editável.\n\nDeseja abrir o original?');
                }

                async openOriginalDocumentReader(sermonId) {
                    const sermon = this.repo.getById(sermonId);
                    if (!sermon?.driveFileId) return this.showToast('O arquivo original não está vinculado.', 'error');
                    if (sermon.editableFileId && !this.confirmOpenOriginal(sermonId)) return;
                    const modal = document.getElementById('sermonReaderModal');
                    const content = document.getElementById('sermonReaderContent');
                    document.getElementById('sermonReaderFileName').textContent = sermon.originalFileName || sermon.title || 'Documento original';
                    content.innerHTML = '<div class="text-sm text-parchment-700"><i class="fa-solid fa-circle-notch fa-spin mr-2"></i>Baixando e preparando o documento...</div>';
                    modal.classList.remove('hidden'); modal.classList.add('flex');
                    try {
                        const token = await this.requestDriveAccessToken();
                        const name = sermon.originalFileName || sermon.title || 'documento';
                        const ext = (name.split('.').pop() || '').toLowerCase();
                        if (ext === 'pages') {
                            const result = await this._getPagesMarkdownForDriveFile(sermon.driveFileId, token, name);
                            await this._renderMarkdownInReader(new File([result.markdown], `${name}.md`, { type: 'text/markdown' }));
                            const status = document.createElement('p');
                            status.className = 'max-w-3xl mx-auto mt-4 text-xs text-parchment-600';
                            status.textContent = result.fromCache
                                ? 'Leitura recuperada do cache local. O arquivo original foi verificado no Google Drive.'
                                : 'Leitura preparada e armazenada em cache neste navegador.';
                            content.appendChild(status);
                            return;
                        }
                        const res = await this._fetchWithTimeout(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(sermon.driveFileId)}?alt=media`, { headers: { Authorization: `Bearer ${token}` } });
                        if (!res.ok) throw new Error(res.status === 403 || res.status === 404 ? 'A conta Google conectada não tem permissão para ler este arquivo.' : `Falha ao baixar o original (${res.status}).`);
                        const blob = await res.blob();
                        const file = new File([blob], name, { type: sermon.originalMimeType || blob.type });
                        if (ext === 'pdf') {
                            await this._renderPdfInReader(file);
                        } else if (ext === 'md') {
                            await this._renderMarkdownInReader(file);
                        } else if (ext === 'txt') {
                            await this._renderTextInReader(file);
                        } else if (ext === 'rtf') {
                            const text = await this._extractTextFromFile(file);
                            content.innerHTML = '';
                            const article = document.createElement('article');
                            article.className = 'max-w-3xl mx-auto whitespace-pre-wrap break-words text-sm leading-7 text-parchment-900 font-serif';
                            article.textContent = text || 'O arquivo RTF não contém texto legível.';
                            content.appendChild(article);
                        } else {
                            const text = await this._extractTextFromFile(file);
                            content.innerHTML = '';
                            const article = document.createElement('article');
                            article.className = 'max-w-3xl mx-auto whitespace-pre-wrap break-words text-sm leading-7 text-parchment-900 font-serif';
                            article.textContent = text || 'Não foi possível extrair texto deste documento.';
                            content.appendChild(article);
                        }
                    } catch (error) {
                        console.error('Erro no leitor interno:', error);
                        content.innerHTML = '';
                        const msg = document.createElement('p'); msg.className = 'text-sm text-rose-700'; msg.textContent = error.message || 'Não foi possível abrir o documento.';
                        content.appendChild(msg);
                    }
                }

                async _renderPdfInReader(file) {
                    await this._loadExternalScript('https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js');
                    const pdfjs = window.pdfjsLib;
                    pdfjs.GlobalWorkerOptions.workerSrc = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
                    const pdf = await pdfjs.getDocument({ data: await file.arrayBuffer() }).promise;
                    const content = document.getElementById('sermonReaderContent');
                    content.innerHTML = '';
                    for (let pageNo = 1; pageNo <= pdf.numPages; pageNo++) {
                        const page = await pdf.getPage(pageNo);
                        const viewport = page.getViewport({ scale: 1.25 });
                        const canvas = document.createElement('canvas');
                        canvas.className = 'block mx-auto mb-6 max-w-full h-auto shadow-lg border border-parchment-200';
                        canvas.width = viewport.width; canvas.height = viewport.height;
                        content.appendChild(canvas);
                        await page.render({ canvasContext: canvas.getContext('2d'), viewport }).promise;
                    }
                }

                closeDocumentReader() {
                    const modal = document.getElementById('sermonReaderModal');
                    modal.classList.add('hidden'); modal.classList.remove('flex');
                    document.getElementById('sermonReaderContent').innerHTML = '';
                }

                closeDetailModal() {
                    this.toggleDeleteConfirm(false);
                    this.state.activeSermonId = null;
                    const modal = document.getElementById('detailModal');
                    modal.classList.add('hidden');
                    modal.classList.remove('flex');
                }

                toggleDeleteConfirm(show) {
                    const box = document.getElementById('deleteConfirmBox');
                    box.classList.toggle('hidden', !show);
                    box.classList.toggle('flex', show);
                    if (!show) return;

                    const sermon = this.repo.getById(this.state.activeSermonId);
                    if (!sermon) return;
                    const files = [];
                    if (sermon.driveFileId) files.push({ id: sermon.driveFileId, name: sermon.originalFileName || 'Documento original' });
                    if (sermon.editableFileId && sermon.editableFileId !== sermon.driveFileId) files.push({ id: sermon.editableFileId, name: sermon.editableFileName || 'Cópia editável (DOCX)' });

                    document.getElementById('deleteConfirmTitle').textContent = 'Como deseja excluir este sermão?';
                    document.getElementById('deleteConfirmDescription').textContent = files.length
                        ? 'Você pode preservar os documentos no Google Drive ou também movê-los para a lixeira.'
                        : 'Este sermão não possui arquivos vinculados para remover do Google Drive.';
                    document.getElementById('deleteLinkedFiles').innerHTML = files.length
                        ? files.map(file => `<li>${this.escapeHtml(file.name)}</li>`).join('')
                        : '<li>Nenhum arquivo vinculado</li>';
                    document.getElementById('deleteConfirmNote').textContent = files.length
                        ? 'Os arquivos serão movidos para a lixeira do Google Drive (não apagados permanentemente). A operação depende das permissões da sua conta.'
                        : 'Somente a ficha do sermão será removida da estante.';
                    document.getElementById('deleteOperationStatus').classList.add('hidden');
                    document.getElementById('deleteInitialActions').classList.remove('hidden');
                    document.getElementById('deleteFailureActions').classList.add('hidden');
                    document.getElementById('confirmDeleteDriveFilesBtn').disabled = files.length === 0;
                    document.getElementById('confirmDeleteDriveFilesBtn').classList.toggle('opacity-50', files.length === 0);
                }

                async _deleteSermonRecord(sermonId, successMessage = 'Sermão excluído da estante.') {
                    await this.repo.delete(sermonId);
                    this.closeDetailModal();
                    this.renderAll();
                    this.showToast(successMessage);
                }

                async deleteSermonRecordAfterDriveFailure(sermonId) {
                    return this._withBusyOperation('sermon-delete-after-drive-failure', 'Finalizando exclusão da ficha...', () => this._deleteSermonRecordAfterDriveFailureInternal(sermonId));
                }

                async _deleteSermonRecordAfterDriveFailureInternal(sermonId) {
                    try {
                        this._setBusy('Excluindo a ficha da estante...');
                        await this._deleteSermonRecord(sermonId, 'Ficha excluída. Confira o relatório: alguns arquivos podem continuar no Google Drive.');
                    } catch (error) {
                        console.error('Erro ao excluir ficha:', error);
                        this.showToast('Não foi possível excluir a ficha. Ela continua na estante.', 'error');
                    } finally {
                        this._setBusy(null);
                    }
                }

                async deleteSermon(sermonId, deleteDriveFiles = false) {
                    return this._withBusyOperation('sermon-delete', 'Excluindo sermão...', () => this._deleteSermonInternal(sermonId, deleteDriveFiles));
                }

                async _deleteSermonInternal(sermonId, deleteDriveFiles = false) {
                    const sermon = this.repo.getById(sermonId);
                    if (!sermon) return this.showToast('Este sermão não foi encontrado.', 'error');
                    const files = [];
                    if (deleteDriveFiles && sermon.driveFileId) files.push({ id: sermon.driveFileId, name: sermon.originalFileName || 'Documento original' });
                    if (deleteDriveFiles && sermon.editableFileId && sermon.editableFileId !== sermon.driveFileId) files.push({ id: sermon.editableFileId, name: sermon.editableFileName || 'Cópia editável (DOCX)' });

                    try {
                        this._setBusy(deleteDriveFiles ? 'Conectando ao Google Drive...' : 'Excluindo sermão da estante...');
                        if (deleteDriveFiles && files.length) {
                            const token = await this.requestDriveAccessToken();
                            const results = [];
                            for (const file of files) {
                                this._setBusy(`Movendo para a lixeira do Google Drive...\n${file.name}`);
                                try {
                                    const response = await this._fetchWithTimeout(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(file.id)}?fields=id,name,trashed`, {
                                        method: 'PATCH',
                                        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
                                        body: JSON.stringify({ trashed: true })
                                    });
                                    if (!response.ok) {
                                        let detail = '';
                                        try { const data = await response.json(); detail = data?.error?.message || ''; } catch (_) {}
                                        throw new Error(`HTTP ${response.status}${detail ? `: ${detail}` : ''}`);
                                    }
                                    results.push({ ...file, ok: true });
                                } catch (error) {
                                    results.push({ ...file, ok: false, error: error.message || 'Falha sem detalhes' });
                                }
                            }

                            const failed = results.filter(result => !result.ok);
                            if (failed.length) {
                                const succeeded = results.filter(result => result.ok);
                                const report = [
                                    succeeded.length ? `Movidos para a lixeira:\n${succeeded.map(file => `• ${file.name}`).join('\n')}` : 'Nenhum arquivo foi movido para a lixeira.',
                                    `\nNão foi possível mover:\n${failed.map(file => `• ${file.name}: ${file.error}`).join('\n')}`,
                                    '\nA ficha ainda não foi excluída. Você pode mantê-la na estante ou excluí-la mesmo assim; os arquivos que falharam permanecerão no Drive.'
                                ].join('\n');
                                const status = document.getElementById('deleteOperationStatus');
                                status.textContent = report;
                                status.classList.remove('hidden');
                                document.getElementById('deleteConfirmTitle').textContent = 'A exclusão no Drive foi parcial';
                                document.getElementById('deleteConfirmDescription').textContent = 'Verifique o resultado antes de decidir o que fazer com a ficha.';
                                document.getElementById('deleteInitialActions').classList.add('hidden');
                                document.getElementById('deleteFailureActions').classList.remove('hidden');
                                this.showToast('Alguns arquivos não puderam ser movidos para a lixeira.', 'error');
                                return;
                            }
                        }

                        this._setBusy('Finalizando a exclusão da ficha...');
                        await this._deleteSermonRecord(sermonId, deleteDriveFiles && files.length
                            ? 'Sermão e arquivos vinculados movidos para a lixeira do Drive.'
                            : 'Sermão excluído da estante.');
                    } catch (error) {
                        console.error('Erro ao excluir sermão:', error);
                        const status = document.getElementById('deleteOperationStatus');
                        if (status) {
                            status.textContent = `Não foi possível concluir a operação: ${error.message || 'erro desconhecido'}.\nA ficha permanece na estante. Se algum arquivo já tiver sido movido para a lixeira, ele poderá ser restaurado pelo Google Drive.`;
                            status.classList.remove('hidden');
                            document.getElementById('deleteConfirmTitle').textContent = 'Não foi possível concluir a exclusão';
                            document.getElementById('deleteInitialActions').classList.add('hidden');
                            document.getElementById('deleteFailureActions').classList.remove('hidden');
                        }
                        this.showToast('Erro ao excluir. A ficha foi mantida na estante.', 'error');
                    } finally {
                        this._setBusy(null);
                    }
                }

                togglePreachingForm(forceState = null) {
                    const form = document.getElementById('preachingLogForm');
                    const shouldShow = forceState !== null ? forceState : form.classList.contains('hidden');
                    form.classList.toggle('hidden', !shouldShow);
                    if (shouldShow) {
                        document.getElementById('logLocationInput').focus();
                    }
                }

                async handleAddPreachingLog(event) {
                    event.preventDefault();
                    if (!this.state.activeSermonId) return;

                    const date = document.getElementById('logDateInput').value;
                    const location = document.getElementById('logLocationInput').value;
                    const notes = document.getElementById('logNotesInput').value;

                    try {
                        const updated = await this.repo.addPreachingLog(this.state.activeSermonId, {
                            date,
                            location,
                            notes
                        });
                        if (updated) {
                            document.getElementById('preachingLogForm').reset();
                            document.getElementById('logDateInput').value = getLocalIsoDate();
                            this.togglePreachingForm(false);
                            document.getElementById('detailStatusBadge').innerHTML = this.getStatusBadgeHTML(updated.status);
                            this.renderPreachingHistory(updated);
                            this.renderAll();
                            this.showToast('Pregação registrada no histórico!');
                        }
                    } catch (error) {
                        console.error('Erro ao adicionar pregação:', error);
                        this.showToast('Erro ao salvar registro de pregação.', 'error');
                    }
                }

                async deletePreachingLog(logId) {
                    if (!this.state.activeSermonId) return;
                    try {
                        const updated = await this.repo.deletePreachingLog(this.state.activeSermonId, logId);
                        if (updated) {
                            this.renderPreachingHistory(updated);
                            this.renderAll();
                            this.showToast('Registro removido.');
                        }
                    } catch (error) {
                        console.error('Erro ao remover registro:', error);
                        this.showToast('Erro ao remover registro.', 'error');
                    }
                }

                renderPreachingHistory(sermon) {
                    const listEl = document.getElementById('preachingHistoryList');
                    const infoEl = document.getElementById('detailLastPreachedInfo');
                    const history = [...(sermon.preachingHistory || [])].sort((a, b) => new Date(b.date) - new Date(a.date));

                    if (history.length === 0) {
                        infoEl.textContent = 'Ainda não há pregações registradas para esta mensagem.';
                        listEl.innerHTML = `
                            <div class="bg-white border border-dashed border-parchment-300 rounded-xl p-6 text-center text-xs text-parchment-800/65">
                                Clique em <strong>"Registrar Pregação"</strong> para adicionar data, igreja/local e observações.
                            </div>
                        `;
                        return;
                    }

                    const latest = history[0];
                    infoEl.innerHTML = `Última vez pregado: <strong class="text-parchment-900">${this.getTimeAgoText(latest.date)}</strong> (${this.formatDateBR(latest.date)} em ${this.escapeHtml(latest.location)}) • Total: <strong>${history.length}x</strong>`;

                    listEl.innerHTML = history.map(log => `
                        <div class="bg-white border border-parchment-200 rounded-xl p-3.5 flex items-start justify-between gap-3">
                            <div class="space-y-1">
                                <div class="flex flex-wrap items-center gap-2">
                                    <span class="text-xs font-bold text-wood-800 bg-wood-600/10 px-2.5 py-0.5 rounded-md">
                                        <i class="fa-regular fa-calendar mr-1"></i> ${this.formatDateBR(log.date)}
                                    </span>
                                    <span class="text-xs text-parchment-800/65 font-medium">
                                        (${this.getTimeAgoText(log.date)})
                                    </span>
                                    <span class="text-sm font-semibold text-parchment-900">
                                        ${this.escapeHtml(log.location)}
                                    </span>
                                </div>
                                ${log.notes
                                    ? `<p class="text-xs text-parchment-800/80 pl-1 leading-relaxed">${this.escapeHtml(log.notes)}</p>`
                                    : ''}
                            </div>
                            <button type="button" onclick="app.deletePreachingLog('${log.id}')" title="Remover registro"
                                class="text-parchment-800/40 hover:text-rose-600 p-1.5 rounded-lg transition cursor-pointer shrink-0">
                                <i class="fa-solid fa-trash-can text-xs"></i>
                            </button>
                        </div>
                    `).join('');
                }

                /* =============================================================
                   UTILITÁRIOS DE SEGURANÇA HTML E TOAST
                ============================================================= */
                escapeHtml(str) {
                    if (str === null || str === undefined) return '';
                    return String(str)
                        .replace(/&/g, '&amp;')
                        .replace(/</g, '&lt;')
                        .replace(/>/g, '&gt;')
                        .replace(/"/g, '&quot;')
                        .replace(/'/g, '&#39;');
                }

                showToast(message, type = 'success') {
                    const container = document.getElementById('toastContainer');
                    const toast = document.createElement('div');
                    const bg = type === 'error' ? 'bg-rose-800' : 'bg-parchment-900';

                    toast.className = `${bg} text-parchment-50 text-xs font-medium px-4 py-3 rounded-xl shadow-lg flex items-center gap-2.5 pointer-events-auto transition-all duration-300`;
                    toast.innerHTML = `
                        <i class="fa-solid ${type === 'error' ? 'fa-circle-exclamation text-rose-300' : 'fa-circle-check text-emerald-400'}"></i>
                        <span>${this.escapeHtml(message)}</span>
                    `;

                    container.appendChild(toast);
                    setTimeout(() => {
                        toast.style.opacity = '0';
                        toast.style.transform = 'translateY(8px)';
                        setTimeout(() => toast.remove(), 300);
                    }, 3200);
                }
            }

            window.app = new HomiliaShelfApp();
        })();
    
