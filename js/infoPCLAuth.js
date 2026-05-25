/**
 * infoPCLAuth - Modulo ESM de autenticacion central para infoPCL
 *
 * Convenciones:
 * - Metodos SIN "_" => API publica
 * - Metodos CON "_" => uso interno del framework
 *
 * Dependencias requeridas:
 * - appsmith
 * - storeValue
 * - navigateTo
 * - showAlert
 * - ValidarSesion
 * - CerrarSesion
 */

export const AUTH_STORE_KEYS = {
	SESION_ID: "sesion_id",
	USUARIO_ID: "usuario_id",
	NOMBRE_USUARIO: "nombre_usuario",
	CORREO_ELECTRONICO: "correo_electronico",
	ROLES: "roles",
	USUARIO_AUTENTICADO: "usuario_autenticado",
	PAGINA_AUTORIZADA: "pagina_autorizada"
};

/**
 * Crea una instancia del framework de autenticacion.
 *
 * @param {Object} deps
 * @param {Object} deps.appsmith
 * @param {Function} deps.storeValue
 * @param {Function} deps.navigateTo
 * @param {Function} deps.showAlert
 * @param {Object} deps.ValidarSesion
 * @param {Object} deps.CerrarSesion
 * @returns {Object}
 */
export function createInfoPCLAuth({
	appsmith,
	storeValue,
	navigateTo,
	showAlert,
	ValidarSesion,
	CerrarSesion
}) {
	if (!appsmith) throw new Error("Falta dependencia: appsmith");
	if (!storeValue) throw new Error("Falta dependencia: storeValue");
	if (!navigateTo) throw new Error("Falta dependencia: navigateTo");
	if (!showAlert) throw new Error("Falta dependencia: showAlert");
	if (!ValidarSesion || typeof ValidarSesion.run !== "function") {
		throw new Error("Falta dependencia valida: ValidarSesion.run");
	}
	if (!CerrarSesion || typeof CerrarSesion.run !== "function") {
		throw new Error("Falta dependencia valida: CerrarSesion.run");
	}

	const infoPCLAuth = {
		// =====================================================
		// AUTENTICACION CENTRAL - infoPCL
		// =====================================================

		/**
         * Claves centralizadas del store.
         * Usar estas constantes evita typos.
         */
		VARS: AUTH_STORE_KEYS,

		// =====================================================
		// URLS BASE DEL SISTEMA
		// =====================================================
		get urlIngreso() {
			return "http://" + appsmith.URL.hostname + "/app/infopcl/ingreso";
		},

		get urlMenu() {
			return "http://" + appsmith.URL.hostname + "/app/infopcl/menu";
		},

		get urlNoAutorizado() {
			return "http://" + appsmith.URL.hostname + "/app/infopcl/no-autorizado";
		},

		// =====================================================
		// CONFIGURACION CENTRALIZADA DE PAGINAS
		// =====================================================
		/**
         * Devuelve el mapa centralizado de paginas del sistema.
         * Ajusta este mapa segun las paginas reales de infoPCL.
         */
		_obtenerPaginas() {
			return {
				INGRESO: {
					url: this.urlIngreso,
					roles: null
				},
				MENU: {
					url: this.urlMenu,
					roles: null
				},
				NO_AUTORIZADO: {
					url: this.urlNoAutorizado,
					roles: null
				},
				ADMIN_PRODUCTOS: {
					url: "http://" + appsmith.URL.hostname + "/app/infopcl/admin-productos",
					roles: ["ADMINISTRADOR", "PRODUCT_MANAGER"],
					mensajeSinPermiso: "No tienes permisos para acceder a esta pagina."
				}
			};
		},

		// =====================================================
		// MODO EDIT - CONTROL GLOBAL
		// =====================================================
		/**
         * Indica si AppSmith esta en modo edicion.
         */
		_estaEnModoEdicion() {
			return appsmith.mode === "EDIT";
		},

		/**
         * Ejecuta una funcion solo si la app NO esta en modo edicion.
         */
		_ejecutarSiProduccion(fn) {
			if (this._estaEnModoEdicion()) {
				return Promise.resolve();
			}
			return Promise.resolve(fn());
		},

		/**
         * Navegacion controlada y segura.
         * - No navega en modo edicion
         * - Puede mostrar un mensaje opcional
         */
		_navegar(pagina, { mensaje = null, tipo = "error" } = {}) {
			return this._ejecutarSiProduccion(() => {
				if (mensaje) {
					showAlert(mensaje, tipo);
				}
				navigateTo(pagina);
			});
		},

		/**
         * Navegacion sin alertas.
         */
		_navegarSilencioso(pagina) {
			return this._navegar(pagina);
		},

		// =====================================================
		// MINI STATE HELPER
		// =====================================================
		/**
         * Lee un valor del store.
         */
		_get(nombreVariable) {
			return appsmith.store[nombreVariable];
		},

		/**
         * Escribe un valor individual en el store.
         */
		_set(nombreVariable, valor) {
			return storeValue(nombreVariable, valor);
		},

		/**
         * Escribe multiples valores en el store en paralelo.
         */
		_setMuchos(valores) {
			return Promise.all(
				Object.keys(valores).map((clave) => storeValue(clave, valores[clave]))
			);
		},

		/**
         * Limpia multiples valores del store asignando null.
         */
		_limpiarMuchos(claves) {
			return Promise.all(
				claves.map((clave) => storeValue(clave, null))
			);
		},

		// =====================================================
		// HELPERS PUBLICOS DE ESTADO UI
		// =====================================================
		/**
         * Indica si hay un usuario autenticado.
         */
		estaAutenticado() {
			return this._get(this.VARS.USUARIO_AUTENTICADO) === true;
		},

		/**
         * Indica si la pagina actual ya fue autorizada para renderizar contenido.
         */
		estaPaginaAutorizada() {
			return this._get(this.VARS.PAGINA_AUTORIZADA) === true;
		},

		// =====================================================
		// GATE VISUAL (ANTI-FLICKER)
		// =====================================================
		/**
         * Reinicia el estado de autorizacion visual de la pagina.
         */
		_reiniciarPaginaAutorizada() {
			return this._set(this.VARS.PAGINA_AUTORIZADA, false);
		},

		/**
         * Marca la pagina como autorizada para renderizar contenido.
         */
		_marcarPaginaAutorizada() {
			return this._set(this.VARS.PAGINA_AUTORIZADA, true);
		},

		// =====================================================
		// BOOTSTRAP DE SESION (URL -> STORE)
		// =====================================================
		/**
         * Inicializa la sesion leyendo sesion_id desde la URL.
         */
		_inicializarSesionDesdeURL() {
			const sesionURL = appsmith.URL?.queryParams?.sesion_id;

			if (!sesionURL) {
				return Promise.resolve(false);
			}

			if (this._get(this.VARS.SESION_ID)) {
				return Promise.resolve(true);
			}

			return this._set(this.VARS.SESION_ID, sesionURL).then(() => true);
		},

		// =====================================================
		// MANEJO DE SESION
		// =====================================================
		/**
         * Guarda en el store la informacion de sesion devuelta por backend.
         * Retorna el array normalizado de roles.
         */
		_setSesionDesdeResponse(r0) {
			const rolesArr = (r0.roles || "")
			.split(",")
			.map((r) => r.trim())
			.filter(Boolean);

			return this._setMuchos({
				[this.VARS.SESION_ID]: r0.sesion_id,
				[this.VARS.USUARIO_ID]: r0.usuario_id,
				[this.VARS.NOMBRE_USUARIO]: r0.nombre_usuario,
				[this.VARS.CORREO_ELECTRONICO]: r0.correo_electronico,
				[this.VARS.ROLES]: rolesArr,
				[this.VARS.USUARIO_AUTENTICADO]: true
			}).then(() => rolesArr);
		},

		/**
         * Limpia completamente la sesion actual.
         */
		_limpiarSesion() {
			return this._setMuchos({
				[this.VARS.SESION_ID]: null,
				[this.VARS.USUARIO_ID]: null,
				[this.VARS.NOMBRE_USUARIO]: null,
				[this.VARS.CORREO_ELECTRONICO]: null,
				[this.VARS.ROLES]: null,
				[this.VARS.USUARIO_AUTENTICADO]: false,
				[this.VARS.PAGINA_AUTORIZADA]: false
			});
		},

		// =====================================================
		// VALIDACION DE SESION (BACKEND)
		// =====================================================
		/**
         * Valida la sesion contra el backend y refresca store si es valida.
         */
		_validarYRefrescarSesion() {
			const sesionId = this._get(this.VARS.SESION_ID);

			if (!sesionId) {
				return Promise.resolve({
					ok: false,
					sesionVacia: true
				});
			}

			return ValidarSesion.run({ p_sesion_id: sesionId })
				.then((response) => {
				const r0 = response && response[0];

				if (r0 && r0.resultado === "OK") {
					return this._setSesionDesdeResponse(r0).then((rolesArr) => ({
						ok: true,
						roles: rolesArr
					}));
				}

				return {
					ok: false,
					sesionVacia: false,
					motivo: r0?.resultado || "Sesion invalida."
				};
			})
				.catch(() => ({
				ok: false,
				sesionVacia: false,
				motivo: "Error al validar la sesion."
			}));
		},

		// =====================================================
		// API PRINCIPAL - GUARD DE ACCESO
		// =====================================================
		/**
         * Protege una pagina de forma generica.
         */
		protegerAcceso(config = {}) {
			const {
				roles = null,
				redirigirA = this.urlIngreso,
				paginaSinPermiso = this.urlNoAutorizado,
				mensajeSinPermiso = "No tienes permisos para acceder a esta pagina."
			} = config;

			return this._reiniciarPaginaAutorizada()
				.then(() => this._inicializarSesionDesdeURL())
				.then(() => this._validarYRefrescarSesion())
				.then((res) => {
				if (!res.ok) {
					return this.irAIngresoLimpiandoSesion(
						res.sesionVacia ? null : res.motivo
					).then(() => false);
				}

				if (!roles) {
					return this._marcarPaginaAutorizada().then(() => true);
				}

				const rolesUsuario = res.roles || [];
				const rolesRequeridos = Array.isArray(roles) ? roles : [roles];

				const tieneAcceso = rolesRequeridos.some((rol) =>
																								 rolesUsuario.includes(rol)
																								);

				if (!tieneAcceso) {
					return this._navegar(paginaSinPermiso, {
						mensaje: mensajeSinPermiso
					}).then(() => false);
				}

				return this._marcarPaginaAutorizada().then(() => true);
			});
		},

		// =====================================================
		// ROUTING CENTRALIZADO POR PAGINA
		// =====================================================
		/**
         * Protege una pagina usando su configuracion centralizada.
         */
		protegerPagina(nombrePagina) {
			const paginas = this._obtenerPaginas();
			const pagina = paginas[nombrePagina];

			if (!pagina) {
				showAlert("La pagina '" + nombrePagina + "' no esta configurada.", "error");
				return Promise.resolve(false);
			}

			return this.protegerAcceso({
				roles: pagina.roles || null,
				redirigirA: this.urlIngreso,
				paginaSinPermiso: this.urlNoAutorizado,
				mensajeSinPermiso:
				pagina.mensajeSinPermiso || "No tienes permisos para acceder a esta pagina."
			});
		},

		/**
         * Navega a una pagina configurada centralmente.
         */
		irAPagina(nombrePagina, mensaje = null) {
			const paginas = this._obtenerPaginas();
			const pagina = paginas[nombrePagina];

			if (!pagina) {
				showAlert("La pagina '" + nombrePagina + "' no esta configurada.", "error");
				return Promise.resolve(false);
			}

			if (mensaje) {
				return this._navegar(pagina.url, { mensaje });
			}

			return this._navegarSilencioso(pagina.url);
		},

		// =====================================================
		// API PUBLICA - UTILIDADES
		// =====================================================
		/**
         * Verifica si el usuario actual tiene un rol especifico.
         */
		tieneRol(rol) {
			const roles = this._get(this.VARS.ROLES);
			if (!roles) return false;
			return roles.includes(rol);
		},

		/**
         * Cierra la sesion de forma controlada.
         */
		cerrarSesion() {
			return CerrarSesion.run({
				p_sesion_id: this._get(this.VARS.SESION_ID)
			})
				.catch(() => {
				showAlert("Error al cerrar la sesion.", "error");
			})
				.then(() => this._limpiarSesion())
				.then(() => this._navegarSilencioso(this.urlIngreso));
		},

		/**
         * Limpia la sesion local y redirige a la pagina de ingreso.
         */
		irAIngresoLimpiandoSesion(mensaje = null) {
			return this._limpiarSesion().then(() => {
				if (mensaje) {
					return this._navegar(this.urlIngreso, { mensaje });
				}
				return this._navegarSilencioso(this.urlIngreso);
			});
		},

		/**
         * Inicializa la pagina de ingreso de forma segura.
         * Debe ejecutarse en el onLoad de la pagina de ingreso.
         */
		reiniciarIngreso() {
			return this._limpiarSesion();
		},

		/**
         * Procesa el resultado del login.
         */
		procesarLogin(data, paginaDestino = "MENU") {
			const r0 = data && data[0];

			if (!r0 || r0.resultado !== "OK") {
				showAlert(r0?.resultado || "Error de autenticacion.", "error");
				return Promise.resolve(false);
			}

			return this._setSesionDesdeResponse(r0)
				.then(() => this.irAPagina(paginaDestino));
		}
	};

	return infoPCLAuth;
}

export default createInfoPCLAuth;
