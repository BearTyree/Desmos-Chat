//used to manipulate the calculator
import { startDesmos, Desmos } from './Scripts/desmos.js';
//import pages and styles
import mainPage from './Pages/main.html';
import './Styles/main.css';

//called once page loads
export function Start() {
	//change from loading page to mainpage
	document.body.innerHTML = mainPage;

	//load desmos so Desmos can be used
	startDesmos();
	//set Desmos to the calculator element
	var calculatorElement = document.getElementById('calculator');
	var calculator = Desmos.GraphingCalculator(calculatorElement, {});

	//connect to the chat server, using polling to avoid cors issues
	let socket = {};
	let socketOns = [];
	let token;
	socket.on = (eventType, callback) => {
		socketOns.push({ eventType, callback });
	};
	socket.emit = async (event, ...args) => {
		if (event == 'roomName') {
			socket.ws = new WebSocket(process.env.API_URL + 'room/' + args.join('/') + '/websocket');
			await new Promise((resolve, reject) => {
				socket.ws.onopen = () => {
					resolve();
				};
				socket.ws.onerror = (error) => {
					reject(error);
				};
			});

			socket.ws.addEventListener('message', function (event) {
				const { eventType, data } = JSON.parse(event.data);
				try {
					socketOns.find((e) => e.eventType == eventType).callback(...data);
				} catch (e) {
					console.log(eventType, e);
				}
			});

			const handleClose = async (event) => {
				socket.ws = new WebSocket(process.env.API_URL + 'room/' + args.join('/') + '/websocket/reconnect');
				await new Promise((resolve, reject) => {
					socket.ws.onopen = () => {
						socket.emit('username', username, token, true);
						console.log('reconnecting');
						resolve();
					};
					socket.ws.onerror = (error) => {
						reject(error);
					};
				});
				socket.ws.addEventListener('message', function (event) {
					const { eventType, data } = JSON.parse(event.data);
					try {
						socketOns.find((e) => e.eventType == eventType).callback(...data);
					} catch (e) {
						console.log(eventType, e);
					}
				});
				socket.ws.addEventListener('close', handleClose);
			};
			socket.ws.addEventListener('close', handleClose);

			return;
		}

		const message = JSON.stringify({ event, args });
		socket.ws.send(message);

		return;
	};

	let inputValue = '';
	let input;

	let currentPage = 'enterRoomName';
	let previousPage = 'enterRoomName';

	let messages = [];
	let oldMessages = [];

	let username;

	let isChatSelected = true;
	let savedState;

	function setCurrentPage(page) {
		previousPage = currentPage;
		currentPage = page;
		renderPage();
	}

	function focusLastExpression() {
		if (input != undefined) {
			input.removeEventListener('keydown', (e) => {
				keyPressed(e);
			});
			input.removeEventListener('input', () => {
				updateSelectionRange();
				setInputValue();
			});
			input.removeEventListener('select', updateSelectionRange);
			input.removeEventListener('keyup', updateSelectionRange);
			input.removeEventListener('mouseup', updateSelectionRange);
			input.removeEventListener('touchend', updateSelectionRange);
		}

		input = document.querySelector(`.dcg-template-expressioneach .dcg-smart-textarea[aria-label="Note ${messages.length + 1}"]`);
		if (input != undefined) {
			input.setSelectionRange(selectionStart, selectionEnd);
			input.addEventListener('input', () => {
				updateSelectionRange();
				setInputValue();
			});
			input.addEventListener('keydown', (e) => {
				keyPressed(e);
			});
			input.addEventListener('select', updateSelectionRange);
			input.addEventListener('keyup', updateSelectionRange);
			input.addEventListener('mouseup', updateSelectionRange);
			input.addEventListener('touchend', updateSelectionRange);
			if (isChatSelected) {
				input.focus();
				calculator.pleaseFocusLastExpression();
			}
			return;
		} else {
			// calculator.pleaseFocusLastExpression();
			if (currentPage != 'waitingRoom') {
				setTimeout(() => {
					focusLastExpression();
				}, 1);
			}
		}
		function setInputValue() {
			inputValue = input.value;
		}
	}
	renderPage();
	focusLastExpression();
	let selectionStart = 0;
	let selectionEnd = 0;
	function updateSelectionRange() {
		selectionStart = input.selectionStart;
		selectionEnd = input.selectionEnd;
	}
	let roomName;
	function keyPressed(e) {
		if (isChatSelected) {
			if (e.key == 'Enter') {
				renderPage();
				focusLastExpression();
				if (inputValue !== '') {
					switch (currentPage) {
						case 'enterRoomName':
							console.log(socket.emit);
							socket.emit('roomName', inputValue);
							roomName = inputValue;
							inputValue = '';
							setCurrentPage('waitingRoom');
							messages = [];
							if (savedState) {
								calculator.setState(savedState);
							} else {
								calculator.setState({
									version: 10,
									expressions: {
										list: [
											{
												type: 'expression',
												id: 1,
												latex: '',
											},
											{
												type: 'expression',
												id: 2,
												latex: '',
											},
										],
									},
								});
							}
							calculator.pleaseFocusLastExpression();
							break;
						case 'enterPassword':
							socket.emit('password', inputValue);
							inputValue = '';
							setCurrentPage('waitingRoom');
							messages = [];
							if (savedState) {
								calculator.setState(savedState);
							} else {
								calculator.setState({
									version: 10,
									expressions: {
										list: [
											{
												type: 'expression',
												id: 1,
												latex: '',
											},
										],
									},
								});
							}
							calculator.pleaseFocusLastExpression();
							break;
						case 'chooseUsername':
							username = inputValue;
							inputValue = '';
							messages = [...oldMessages];
							console.log(socket.emit);
							socket.emit('username', username, token);
							setCurrentPage('chatRoom');
							renderPage();
							focusLastExpression();
							calculator.pleaseFocusLastExpression();
							break;
						case 'chatRoom':
							socket.emit('message', username, inputValue);
							inputValue = '';
							focusLastExpression();
						default:
							focusLastExpression();
							break;
					}
				} else {
					if (currentPage == 'enterPassword' || currentPage == 'enterRoomName') {
						setCurrentPage('waitingRoom');
						messages = [];
						if (savedState) {
							calculator.setState(savedState);
						} else {
							calculator.setState({
								version: 10,
								expressions: {
									list: [
										{
											type: 'expression',
											id: 1,
											latex: '',
										},
										{
											type: 'expression',
											id: 2,
											latex: '',
										},
									],
								},
							});
						}
						calculator.pleaseFocusLastExpression();
					}
				}
			}
		}
	}

	document.addEventListener('keydown', (e) => {
		switch (e.key) {
			case 'Escape':
				switch (currentPage) {
					case 'waitingRoom':
						setCurrentPage(previousPage);
						focusLastExpression();
						break;
					default:
						setCurrentPage('waitingRoom');
						if (savedState) {
							calculator.setState(savedState);
						} else {
							calculator.setState({
								version: 10,
								expressions: {
									list: [
										{
											type: 'expression',
											id: 1,
											latex: '',
										},
									],
								},
							});
						}
						break;
				}
			// default:
			//   switch (currentPage) {
			//     case 'waitingRoom':
			//       savedState = calculator.getState();
			//       break;
			//   }
		}
	});

	calculator.observeEvent('change', () => {
		if (currentPage == 'waitingRoom') {
			savedState = calculator.getState();
		}
	});

	function renderPage() {
		if (currentPage == 'chatRoom') {
			renderChatRoom();
		}
		if (currentPage == 'enterRoomName') {
			calculator.setState({
				version: 10,
				expressions: {
					list: [
						{
							type: 'text',
							id: (messages.length + 1).toString(),
							text: inputValue,
						},
					],
				},
			});
		}
		if (currentPage == 'enterPassword') {
			calculator.setState({
				version: 10,
				expressions: {
					list: [
						{
							type: 'text',
							id: (messages.length + 1).toString(),
							text: inputValue,
						},
					],
				},
			});
		}
		if (currentPage == 'chooseUsername') {
			messages = [{ message: 'Choose Username', readonly: true }];
			calculator.setState({
				version: 10,
				expressions: {
					list: [
						...messages.map((msg, index) => {
							return {
								type: 'text',
								id: index,
								text: msg.message,
								readonly: true,
							};
						}),
						{
							type: 'text',
							id: (messages.length + 1).toString(),
							text: inputValue,
						},
					],
				},
			});
			focusLastExpression();
		}
	}

	function renderChatRoom() {
		calculator.setState({
			version: 10,
			expressions: {
				list: [
					...messages.map((msg, index) => {
						return {
							type: 'text',
							id: index,
							text: msg.username + ': ' + msg.message,
							readonly: true,
						};
					}),
					{
						type: 'text',
						id: (messages.length + 1).toString(),
						text: inputValue,
					},
				],
			},
		});

		focusLastExpression();
	}

	socket.on('message', (username, text) => {
		messages.push({ username: username, message: text });
		if (currentPage == 'chatRoom') {
			renderPage();
		}
	});

	socket.on('event', (event) => {
		console.log(event);
		switch (event) {
			case 'joined room':
				inputValue = '';
				setCurrentPage('chooseUsername');
				messages = [{ message: 'Choose Username', readonly: true }];
				calculator.setState({
					version: 10,
					expressions: {
						list: [
							...messages.map((msg, index) => {
								return {
									type: 'text',
									id: index,
									text: msg.message,
									readonly: true,
								};
							}),
							{
								type: 'text',
								id: (messages.length + 1).toString(),
								text: inputValue,
							},
						],
					},
				});
				focusLastExpression();
				break;
			case 'password required':
				break;
		}
	});
	socket.on('enterPassword', () => {
		setCurrentPage('enterPassword');
		renderPage();
		focusLastExpression();
	});
	socket.on('message history', (msgs) => {
		console.log(msgs);
		oldMessages = msgs.map((msg) => {
			return { username: msg.username, message: msg.text };
		});
		console.log(oldMessages);
	});
	socket.on('token', (tkn) => {
		token = tkn;
	});
	socket.on('connection', (status) => {
		console.log('connection', status);
	});

	document.addEventListener('click', (e) => {
		updateIsChatSelected(e);
		updateSelectionRange();
	});

	function updateIsChatSelected() {
		isChatSelected = calculator.isAnyExpressionSelected;
	}
}
