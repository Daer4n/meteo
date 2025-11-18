// Application météo simple
// Fonctinnement :
// - Lit 'conf.json' pour obtenir {"city":"Nom de la ville"}
// - Utilise l'API de Open-Meteo pour obtenir latitude/longitude
// - Utilise l'API Open-Meteo pour récupérer la météo actuelle (sans clé)
// - Surveille 'conf.json' toutes les 5s pour un changement de ville et actualise toutes les heures

const CONF_URL = './conf.json';
const CONF_REFRESH_MS = 5000;
const HOURLY_MS = 60 * 60 * 1000;

let currentCity = null;
let currentPlace = null; // {latitude, longitude, timezone, name}
let hourlyTimer = null;

const elStatus = document.getElementById('status');
const elCity = document.getElementById('city');
const elTemp = document.getElementById('temp');
const elWindSpeed = document.getElementById('windspeed');
const elCondition = document.getElementById('condition');

/**
 * Met à jour le message de statut affiché à l'utilisateur.
 * @param {string} msg - Message à afficher dans la zone de statut
 * @param {boolean} [isError=false] - Si true, applique le style d'erreur
 */
function setStatus(msg, isError = false) {
	if (elStatus) {
		elStatus.textContent = msg;
		elStatus.classList.toggle('error', !!isError);
	} else {
		console.log('STATUS:', msg);
	}
}

/**
 * Récupère du JSON depuis une URL et lance une erreur si la réponse HTTP n'est pas OK
 * @param {string} url - L'URL à interroger
 * @returns {Promise<any>} Le contenu JSON parsé
 */
async function safeJsonFetch(url) {
	const response = await fetch(url);
	if (!response.ok) {
		throw new Error(`${response.status} ${response.statusText}`);
	};
	return response.json();
}

/**
 * Lit le fichier 'conf.json' depuis le serveur et renvoie le nom de la ville configurée.
 * @returns {Promise<string|null>} Le nom de la ville configurée, ou null si absent.
 */
async function readConfCity() {
	try {
		const data = await safeJsonFetch(CONF_URL);
		if (!data || !data.city) {
			return null
		};
		return String(data.city).trim();
	} catch (err) {
		throw new Error('Impossible de lire conf.json : ' + err.message);
	}
}

/**
 * Géo-localise un nom de lieu via l'API de géocodage Open-Meteo et choisit le premier résultat retourné par l'API.
 * @param {string} name - Le nom de la ville/lieu à géocoder.
 * @returns {Promise<{name:string,latitude:number,longitude:number,timezone?:string}>}
 */
async function geocodeCity(name) {
	const url = 'https://geocoding-api.open-meteo.com/v1/search?name=' + encodeURIComponent(name) + '&count=1&language=fr';
	const data = await safeJsonFetch(url);
	if (data && Array.isArray(data.results) && data.results.length > 0) {
		const res = data.results[0];
		return { name: res.name + (res.country ? ', ' + res.country : ''), latitude: res.latitude, longitude: res.longitude, timezone: res.timezone };
	}
	throw new Error('Lieu introuvable pour "' + name + '"');
}

/**
 * Récupère la météo actuelle pour un lieu donné via l'API
 * @param {{latitude:number,longitude:number,timezone?:string}} place - Coordonnées et timezone(optionnelle)
 * @returns {Promise<object>} Objet météo (temperature, weathercode, time, ...).
 */
async function fetchWeather(place) {
	const url = `https://api.open-meteo.com/v1/forecast?latitude=${place.latitude}&longitude=${place.longitude}&current_weather=true&timezone=${encodeURIComponent(place.timezone || 'auto')}`;
	const data = await safeJsonFetch(url);
	if (!data || !data.current_weather) throw new Error('Aucune donnée météo retournée');
	return data.current_weather;
}

/**
 * Convertit un code météo Open-Meteo en libellé
 * @param {int} code - Code numérique retourné par l'API
 * @returns {string}
 */
function weatherCodeToText(code) {
	const map = {
		0: 'Ciel dégagé',
		1: 'Principalement dégagé',
		2: 'Partiellement nuageux',
		3: 'Couvert',
		45: 'Brouillard',
		48: 'Brouillard givrant',
		51: 'Bruine légère',
		53: 'Bruine modérée',
		55: 'Bruine dense',
		56: 'Bruine verglaçante légère',
		57: 'Bruine verglaçante dense',
		61: 'Pluie faible',
		63: 'Pluie modérée',
		65: 'Pluie forte',
		66: 'Pluie verglaçante légère',
		67: 'Pluie verglaçante forte',
		71: 'Neige faible',
		73: 'Neige modérée',
		75: 'Neige forte',
		80: 'Averses légères',
		81: 'Averses modérées',
		82: 'Averses violentes',
		95: 'Orage',
		96: 'Orage avec grêle légère',
		99: 'Orage avec grêle forte'
	};
	return map[code] || 'Inconnu';
}

/**
 * Affiche la météo dans l'interface.
 * @param {string} place // Le lieu
 * @param {int | string} weather // La météo actuelle
 */
function displayWeather(place, weather) {
	if (elCity) {
		elCity.textContent = place.name
	};
	if (elTemp) {
		if (typeof weather.temperature === 'number') {
			elTemp.textContent = weather.temperature.toFixed(1) + '°C';
		} else {
			elTemp.textContent = '—';
		}
	};
	if (elWindSpeed) {
		if (typeof weather.windspeed === 'number') {
			elWindSpeed.textContent = weather.windspeed.toFixed(1) + ' km/h';
		} else {
			elWindSpeed.textContent = '—';
		}
	};
	if (elCondition) {
		elCondition.textContent = weatherCodeToText(weather.weathercode)
	};
	setStatus('Dernière mise à jour : ' + new Date().toLocaleTimeString("fr-FR", { hour: '2-digit', minute: '2-digit' }));
}

/**
 * Met à jour l'interface pour une ville donnée : géocodage, récupération météo, affichage.
 * Planifie également une actualisation horaire.
 * @param {string} name
 */
async function updateForCity(name) {
	try {
		setStatus('Recherche de "' + name + '"...');
		const place = await geocodeCity(name);
		currentPlace = place;
		setStatus('Récupération de la météo pour ' + place.name + '...');
		const weather = await fetchWeather(place);
		displayWeather(place, weather);

		if (hourlyTimer) {
			clearInterval(hourlyTimer)
		};

		hourlyTimer = setInterval(async () => {
			try {
				const w = await fetchWeather(currentPlace);
				displayWeather(currentPlace, w);
			} catch (err) {
				console.error(err);
				setStatus('Mise à jour horaire échouée : ' + err.message, true);
			}
		}, HOURLY_MS);

	} catch (err) {
		console.error(err);
		setStatus('Erreur : ' + err.message, true);
		if (elCity) { elCity.textContent = name || '—' };
		if (elTemp) { elTemp.textContent = '—' };
		if (elWindSpeed) { elCondition.textContent = '—' };
		if (elCondition) { elCondition.textContent = '—' };
	}
}

/**
 * Surveille 'conf.json' et lance une mise à jour si la ville change
 */
async function checkConfAndMaybeUpdate() {
	try {
		const city = await readConfCity();
		if (!city) {
			setStatus('Aucune ville définie dans conf.json — veuillez éditer conf.json, exemple : {"city":"Nom de la ville"}', true);
			return;
		}
		if (city !== currentCity) {
			currentCity = city;
			await updateForCity(city);
		}
	} catch (err) {
		console.error(err);
		setStatus('Erreur : ' + err.message, true);
	}
}

// Démarrage
checkConfAndMaybeUpdate();
setInterval(checkConfAndMaybeUpdate, CONF_REFRESH_MS);