import { DurableObject } from 'cloudflare:workers';
import { generateAccessToken, checkPassword, addUser, verifyToken, addRoom, hash } from './Controllers/authController';

export default {
	async fetch(request, env) {
		const url = new URL(request.url);

		let path = url.pathname.slice(1).split('/');

		if (!path[0]) {
			return env.ASSETS.fetch(request);
		}

		switch (path[0]) {
			case 'api':
				return handleApiRequest(path.slice(1), request, env);
			default:
				return new Response('Not found', { status: 404 });
		}
	},
};

async function handleApiRequest(path, request, env) {
	switch (path[0]) {
		case 'room': {
			let name = path[1];

			if (!name) {
				return new Response('Not found', { status: 404 });
			}

			let id = env.CHAT_ROOM.idFromName(name);
			let chatRoomObject = env.CHAT_ROOM.get(id);

			let newUrl = new URL(request.url);
			newUrl.pathname = path.slice(2).join('/');
			if (path[2] == 'websocket') {
				return chatRoomObject.fetch(request);
			}

			return chatRoomObject.handleObjectRequest(request, name);
		}

		case 'login': {
			if (request.method !== 'POST') {
				return new Response('Gotta use a POST request bro', { status: 405 });
			}

			let { username, password } = await request.json();

			let verified = await checkPassword(username, password, env);

			if (!verified) {
				return new Response('I made that bish famoussss', { status: 401 });
			}

			if (verified.err) {
				return new Response(verified.err, { status: 401 });
			}

			return new Response(await generateAccessToken(username, env));
		}

		case 'signup': {
			if (request.method !== 'POST') {
				return new Response('Gotta use a POST request bro', { status: 405 });
			}

			let { username, password } = await request.json();

			let succesful = await addUser(username, password, env);

			if (!succesful) {
				return new Response('how did it even get here?', { status: 401 });
			}

			if (succesful.err) {
				return new Response(succesful.err, { status: 401 });
			}

			return new Response(await generateAccessToken(username, env));
		}

		case 'newToken': {
			if (request.method !== 'POST') {
				return new Response('Gotta use a POST request bro', { status: 405 });
			}

			let { token } = await request.json();

			let username = await verifyToken(token, env);

			if (!username || username.err) {
				return new Response('the raiinnnn', { status: 401 });
			}

			return new Response(await generateAccessToken(username, env));
		}
		default:
			return new Response('Not found', { status: 404 });
	}
}

export class ChatRoom extends DurableObject {
	constructor(state, env) {
		super(state, env);
		this.env = env;
		this.state = state;
		this.storage = state.storage;
		this.clients = new Map();
		this.messages = [];
		this.ctx.blockConcurrencyWhile(async () => {
			this.passwordHash = await this.storage.get('passwordHash');
			console.log(this.passwordHash);
		});
		this.ctx.blockConcurrencyWhile(async () => {
			this.messages = await this.addMessageHistory();
		});
	}

	async addMessageHistory() {
		let loadedMessages = [];
		return new Promise((resolve, reject) => {
			const helper = async (id) => {
				let message = await this.storage.get(`message ${id}`);
				if (!message) {
					resolve(loadedMessages);
				} else {
					loadedMessages.push(message);

					helper(id + 1);
				}
			};
			helper(1);
		});
	}

	async fetch(request) {
		if ((await this.state.storage.get('exists')) !== true) {
			return new Response('no saved graphs', { status: 404 });
		}

		if (request.headers.get('Upgrade') != 'websocket') {
			return new Response('expected websocket', { status: 400 });
		}

		let pair = new WebSocketPair();

		await this.handleSession(pair[1]);

		return new Response(null, { status: 101, webSocket: pair[0] });
	}

	async handleObjectRequest(request, name) {
		let url = new URL(request.url);
		let path = url.pathname
			.split('/')
			.slice(4)
			.filter((p) => p != '');

		switch (path[0]) {
			case 'claim': {
				if ((await this.state.storage.get('exists')) == true) {
					return new Response('thats not yours king', { status: 404 });
				}

				const headers = request.headers;

				const token = headers.get('Authorization').replace('Bearer ', '');

				let username = await verifyToken(token, this.env);

				if (!username || username.err) {
					return new Response('error', { status: 401 });
				}

				await this.state.storage.put('exists', true);
				await this.state.storage.put('owner', username);

				let exists = await this.state.storage.get('exists');
				let owner = await this.state.storage.get('owner');
				let logged;
				try {
					logged = await addRoom(name, this.state.id, username, this.env);
				} catch (error) {
					try {
						await this.state.storage.put('exists', false);
						await this.state.storage.put('owner', undefined);
					} catch (e) {
						return new Response('couldnt set storage', { status: 500 });
					}

					return new Response('couldnt set storage', { status: 500 });
				}

				if (!exists || !owner || !logged) {
					await this.state.storage.put('exists', false);
					await this.state.storage.put('owner', undefined);
					return new Response('couldnt set storage', { status: 500 });
				}

				return new Response('all yours king', { status: 200 });
			}

			case 'setPassword': {
				const headers = request.headers;

				const token = headers.get('Authorization').replace('Bearer ', '');

				let username = await verifyToken(token, this.env);

				if (username !== (await this.storage.get('owner'))) {
					return new Response('thats not yours');
				}

				const { password } = await request.json();

				const passwordHash = await hash(password);

				await this.storage.put('passwordHash', passwordHash);

				this.passwordHash = passwordHash;

				return new Response('all good', { status: 200 });
			}

			default:
				return new Response('Not found', { status: 404 });
		}
	}

	async handleSession(ws) {
		this.state.acceptWebSocket(ws);

		if (await this.storage.get('passwordHash')) {
			ws.send(JSON.stringify({ eventType: 'enterPassword', data: [''] }));
			return;
		}
		ws.send(JSON.stringify({ eventType: 'event', data: ['joined room'] }));
		ws.send(JSON.stringify({ eventType: 'message history', data: [this.messages] }));
	}

	async webSocketMessage(ws, message) {
		const json = JSON.parse(message);
		const event = json.event;
		let data = json.args;

		switch (event) {
			case 'username': {
				this.clients.set(ws, { name: data[0] });
				break;
			}

			case 'message': {
				this.messages.push({ username: data[0], text: data[1] });

				let sendPromises = Array.from(this.clients.keys()).map((client) =>
					client.send(JSON.stringify({ eventType: 'message', data: [...data] }))
				);
				await this.storage.put(`message ${this.messages.length}`, { username: data[0], text: data[1] });
				Promise.all(sendPromises)
					.then(() => {
						console.log('All messages sent successfully.');
					})
					.catch((error) => {
						console.error('Error sending messages:', error);
					});
			}

			case 'password': {
				let password = data[0];

				if ((await hash(password)) !== this.passwordHash) {
					return;
				}
				ws.send(JSON.stringify({ eventType: 'event', data: ['joined room'] }));
				ws.send(JSON.stringify({ eventType: 'message history', data: [this.messages] }));
			}
		}
	}
}
