// ============================================================
// FaceLink - IndexedDB Database Manager
// Manages person records with face descriptors
// ============================================================

const DB_NAME = 'FaceLinkDB';
const DB_VERSION = 1;
const STORE_NAME = 'people';

class FaceLinkDB {
    constructor() {
        this.db = null;
    }

    /** Open and initialize the database */
    async open() {
        return new Promise((resolve, reject) => {
            const request = indexedDB.open(DB_NAME, DB_VERSION);

            request.onupgradeneeded = (event) => {
                const db = event.target.result;
                if (!db.objectStoreNames.contains(STORE_NAME)) {
                    const store = db.createObjectStore(STORE_NAME, { keyPath: 'id' });
                    store.createIndex('name', 'name', { unique: false });
                    store.createIndex('createdAt', 'createdAt', { unique: false });
                }
            };

            request.onsuccess = (event) => {
                this.db = event.target.result;
                resolve(this.db);
            };

            request.onerror = (event) => {
                reject(new Error(`Failed to open database: ${event.target.error}`));
            };
        });
    }

    /** Generate a unique ID */
    generateId() {
        return 'person_' + Date.now() + '_' + Math.random().toString(36).substring(2, 9);
    }

    /** Add a new person to the database */
    async addPerson(personData) {
        const record = {
            id: this.generateId(),
            name: personData.name || '',
            phone: personData.phone || '',
            email: personData.email || '',
            organization: personData.organization || '',
            industry: personData.industry || '',
            interests: personData.interests || [],
            photos: personData.photos || [],           // base64 data URLs
            descriptors: personData.descriptors || [],  // arrays of 128 floats
            createdAt: new Date().toISOString()
        };

        return new Promise((resolve, reject) => {
            const tx = this.db.transaction(STORE_NAME, 'readwrite');
            const store = tx.objectStore(STORE_NAME);
            const request = store.add(record);

            request.onsuccess = () => resolve(record);
            request.onerror = (e) => reject(new Error(`Failed to add person: ${e.target.error}`));
        });
    }

    /** Update an existing person */
    async updatePerson(id, updates) {
        const existing = await this.getPerson(id);
        if (!existing) throw new Error(`Person not found: ${id}`);

        const updated = { ...existing, ...updates, id }; // preserve ID

        return new Promise((resolve, reject) => {
            const tx = this.db.transaction(STORE_NAME, 'readwrite');
            const store = tx.objectStore(STORE_NAME);
            const request = store.put(updated);

            request.onsuccess = () => resolve(updated);
            request.onerror = (e) => reject(new Error(`Failed to update person: ${e.target.error}`));
        });
    }

    /** Delete a person by ID */
    async deletePerson(id) {
        return new Promise((resolve, reject) => {
            const tx = this.db.transaction(STORE_NAME, 'readwrite');
            const store = tx.objectStore(STORE_NAME);
            const request = store.delete(id);

            request.onsuccess = () => resolve(true);
            request.onerror = (e) => reject(new Error(`Failed to delete person: ${e.target.error}`));
        });
    }

    /** Get a single person by ID */
    async getPerson(id) {
        return new Promise((resolve, reject) => {
            const tx = this.db.transaction(STORE_NAME, 'readonly');
            const store = tx.objectStore(STORE_NAME);
            const request = store.get(id);

            request.onsuccess = () => resolve(request.result || null);
            request.onerror = (e) => reject(new Error(`Failed to get person: ${e.target.error}`));
        });
    }

    /** Get all people */
    async getAllPeople() {
        return new Promise((resolve, reject) => {
            const tx = this.db.transaction(STORE_NAME, 'readonly');
            const store = tx.objectStore(STORE_NAME);
            const request = store.getAll();

            request.onsuccess = () => resolve(request.result || []);
            request.onerror = (e) => reject(new Error(`Failed to get people: ${e.target.error}`));
        });
    }

    /** Get total count of people */
    async getCount() {
        return new Promise((resolve, reject) => {
            const tx = this.db.transaction(STORE_NAME, 'readonly');
            const store = tx.objectStore(STORE_NAME);
            const request = store.count();

            request.onsuccess = () => resolve(request.result);
            request.onerror = (e) => reject(new Error(`Failed to count: ${e.target.error}`));
        });
    }

    /** Export entire database as JSON string */
    async exportDatabase() {
        const people = await this.getAllPeople();
        return JSON.stringify({
            version: DB_VERSION,
            exportedAt: new Date().toISOString(),
            appName: 'FaceLink',
            people: people
        }, null, 2);
    }

    /** Import database from JSON string (merges with existing) */
    async importDatabase(jsonString) {
        const data = JSON.parse(jsonString);

        if (!data.people || !Array.isArray(data.people)) {
            throw new Error('Invalid database format: missing "people" array');
        }

        const tx = this.db.transaction(STORE_NAME, 'readwrite');
        const store = tx.objectStore(STORE_NAME);

        let imported = 0;
        let skipped = 0;

        for (const person of data.people) {
            // Check if person already exists (by ID)
            const existing = await new Promise((resolve) => {
                const req = store.get(person.id);
                req.onsuccess = () => resolve(req.result);
                req.onerror = () => resolve(null);
            });

            if (existing) {
                skipped++;
                continue;
            }

            // Validate essential fields
            if (!person.name || !person.descriptors || person.descriptors.length === 0) {
                skipped++;
                continue;
            }

            await new Promise((resolve, reject) => {
                const req = store.put(person);
                req.onsuccess = () => { imported++; resolve(); };
                req.onerror = (e) => { skipped++; resolve(); };
            });
        }

        return { imported, skipped, total: data.people.length };
    }

    /** Clear all people from the database */
    async clearAll() {
        return new Promise((resolve, reject) => {
            const tx = this.db.transaction(STORE_NAME, 'readwrite');
            const store = tx.objectStore(STORE_NAME);
            const request = store.clear();

            request.onsuccess = () => resolve(true);
            request.onerror = (e) => reject(new Error(`Failed to clear database: ${e.target.error}`));
        });
    }
}

// Singleton instance
const faceLinkDB = new FaceLinkDB();
