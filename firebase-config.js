// Configuration Firebase d'Ostel.
// Tant que firebaseConfig vaut null, l'appli fonctionne en mode local (données sur le téléphone).
// Pour partager entre vos téléphones : remplace null par le bloc « firebaseConfig »
// copié depuis la console Firebase (Paramètres du projet → Vos applications → Web).
// Ces valeurs ne sont pas secrètes : ce sont les règles Firestore qui protègent les données.

export const firebaseConfig = null;

/* Exemple :
export const firebaseConfig = {
  apiKey: 'AIza...',
  authDomain: 'ostel-xxxxx.firebaseapp.com',
  projectId: 'ostel-xxxxx',
  storageBucket: 'ostel-xxxxx.firebasestorage.app',
  messagingSenderId: '000000000000',
  appId: '1:000000000000:web:xxxxxxxxxxxx',
};
*/

// Identifiant du document qui contient les données du foyer.
export const FOYER_ID = 'foyer';
