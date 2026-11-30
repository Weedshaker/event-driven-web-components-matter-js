// @ts-check

import { bodySelectorNamespace } from '../atoms/Body.js'

/**
 * matter.js per tick updated props
 @typedef {{
  angle: number,
  angularVelocity: number,
  bid?: string, // bid is not inside the CRDT map value, since key === bid
  collisions: {
    bid: string,
    isGround: boolean
  }[],
  // ctrl can change by userControlled === false bodies by time or collision prioritization. If you need to know the origin uid, see WcBodies.js ctrl.uid
  ctrl: {
    uid: string | '',
    timestamp?: number, // timestamp is a value for userControlled === false, then after some delay the control can change to other client
    userControlled: boolean
  },
  isSleeping: boolean,
  isStatic: boolean,
  position: {x: number, y: number},
  velocity: { x: number, y: number }
}} MatterBody
*/

import { WebWorker } from '../prototypes/WebWorker.js'

export default class MatterBodies extends WebWorker() {
  /**
   * Creates an instance of yjs matter-bodies. The constructor will be called for every custom element using this class when initially created.
   * This controller listens to matter-bodies-observe and controls the bodies set (css/physics) changes by forwarding it to Matter.js through dispatching the event: yjs-matter-bodies
   * uid: needed to determine if a yjs CRDT map change is relevant for matter.js, in case the body is controlled by our client (body.ctrl.uid === uid), we don't need to forward it to Matter.js, since we are the source of data
   * bid: used as key for the yjs CRDT map
   * 
   * @param {any} [options = {namespace=undefined}]
   * @param {*} args
   */
  constructor (options = { namespace: undefined }, ...args) {
    super()

    // set attribute namespace
    if (options.namespace) this.namespace = options.namespace
    else if (!this.namespace) this.namespace = 'yjs-'

    // TODO: Listen to c-users instead of the awareness events analog Body.js
    this.awarenessChangeEventListenerOnce = event => {
      this.globalEventTarget.removeEventListener(`${this.namespace}websocket-awareness-change`, this.awarenessChangeEventListenerOnce)
      this.globalEventTarget.removeEventListener(`${this.namespace}webrtc-awareness-change`, this.awarenessChangeEventListenerOnce)
      this.globalEventTarget.removeEventListener(`${this.namespace}websocket-awareness-update`, this.awarenessChangeEventListenerOnce)
      this.globalEventTarget.removeEventListener(`${this.namespace}webrtc-awareness-update`, this.awarenessChangeEventListenerOnce)
      this.awarenessChangeEventListenerOnce = () => {}
      this.uidResolve(`${bodySelectorNamespace}${JSON.parse(event.detail.uid).uuid}`)
    }

    // this function listens on yjs CRDT changes and forwards the changed bodies to matter.js
    // it filters out yjs action delete, since deletion of the body is controlled by WCBodies.js and subsequently the WCBodiesFactory.js
    // further it filters bodies which are controlled by our self (isSelf === body.ctrl.uid === uid)
    // the resulting keys affiliated with the actions: add or update are forwarded to matter.js through dispatching yjs-matter-bodies
    this.bodiesObserveEventListener = async event => {
      const uid = await this.uid
      // Array.from Map with key (bid) and value {action: "add" | "update" | "delete" | etc. see yjs doc}
      const keys = Array.from(event.detail.yjsEvent?.[0]?.changes?.keys || []).reduce((acc, [key, value]) => {
        if (value.action === 'delete') return acc
        if (!event.detail.type.has(key)) return acc
        const body = event.detail.type.get(key)
        if (!body) return acc
        if (body.ctrl.uid === uid) return acc // the client in ctrl is this client, and since all the changes come from the matter engine, we already have the newest state
        acc.push(key)
        return acc
      }, [])
      if (keys.length) {
        this.dispatchEvent(new CustomEvent(this.getAttribute(`${this.namespace}matter-bodies`) || `${this.namespace}matter-bodies`, {
          detail: {
            keys: keys.map(key => ({
              key,
              getBody: () => ({
                body:{...event.detail.type.get(key), bid: key}
              }) // have bid on matter body for making event.data.bodies delivered to web worker matter digestible
            }))
          },
          bubbles: true,
          cancelable: true,
          composed: true
        }))
      }
    }

    /** @type {Map<string, any>} */
    const setTransactions = new Map()
    let animationFrameId = null
    // sets the a-wc-body received css and for that physics change from matter.js if:
    // body is controlled by ourself, no ctrl is set, we are in collision or sync has been outdated
    // then we take over ctrl.uid = uid
    // excepted are userControlled bodies which are other clients and static bodies, since they don't need to update these flexible props.
    this.setBodyEventListener = async event => {
      // TODO: also sync static bodies (does WcBodies.js)
      // TODO: make this more flexible with ctrl. when !event.detail.isSelf && event.detail.body.ctrl.uid don't just not treat it but make it smarter through ctrl
      // don't deal with other user bodies as well as with static bodies
      const uid = await this.uid
      const isSelf = event.detail.body.ctrl.userControlled && uid === event.detail.body.ctrl.uid
      if (!isSelf && (event.detail.body.ctrl.userControlled || event.detail.body.isStatic)) return
      const key = event.detail.body.bid
      // bid is already the map key for this body, so we remove this for the CRDT and readd it at getBody
      delete event.detail.body.bid
      let body
      if (isSelf) {
        setTransactions.set(key, event.detail.body)
        if (!animationFrameId) animationFrameId = self.requestAnimationFrame(timestamp => _updateMap())
      } else if (
        !(await this.yMap).type.has(key)
        || !(body = (await this.yMap).type.get(key)).ctrl.uid
        || body.ctrl.uid === uid
        || await this.webWorker(detectCollision, event.detail.body.collisions, uid, body.ctrl.uid)
        || body.ctrl.timestamp && (body.ctrl.timestamp + 1000 < Date.now())
      ) {
        // all bodies without a uid
        setTransactions.set(key, {...event.detail.body, ctrl: {
          uid,
          timestamp: Date.now()
        }})
        if (!animationFrameId) animationFrameId = self.requestAnimationFrame(timestamp => _updateMap())
      }
    }
    const detectCollision = (collisions, selfUid, ctrlUid) => {
      return (collisions.some(collision => collision.uid === selfUid) && collisions.every(collision => collision.uid !== ctrlUid))
    }

    let removeTransactions = []
    /** @param {CustomEvent<{bid: string, origin: import('../atoms/Body.js').origin}>} event */
    this.removeBodyEventListener = async event => {
      if (['yjs'].includes(event.detail.origin)) return
      if (!(await this.yMap).type.has(event.detail.bid)) return
      let body
      if (!(body = (await this.yMap).type.get(event.detail.bid))) return
      if (body.ctrl.userControlled && await this.uid !== body.ctrl.uid) return
      removeTransactions.push(event.detail.bid)
      if (!animationFrameId) animationFrameId = self.requestAnimationFrame(timestamp => _updateMap())
    }

    const _updateMap = async () => {
      if (!setTransactions.size && !removeTransactions.length) return
      const {type: yMap, doc} = await this.yMap
      doc.transact(() => {
        Array.from(setTransactions).forEach(([key, body]) => yMap.set(key, body)),
        removeTransactions.forEach(key => yMap.delete(key))
      })
      setTransactions.clear()
      removeTransactions = []
      animationFrameId = null
    }

    /** @type {(any)=>void} */
    this.uidResolve = map => map
    /** @type {Promise<string>} */
    this.uid = new Promise(resolve => (this.uidResolve = resolve))

    /** @type {(any)=>void} */
    this.yMapResolve = map => map
    // yMap holds MatterBody as value without bid
    /** @type {Promise<{type: import("../../event-driven-web-components-yjs/src/es/dependencies/yjs.js").Map, doc: import("../../event-driven-web-components-yjs/src/es/dependencies/yjs.js").Doc}>} */
    this.yMap = new Promise(resolve => (this.yMapResolve = resolve))
  }

  connectedCallback () {
    this.globalEventTarget.addEventListener(`${this.namespace}websocket-awareness-change`, this.awarenessChangeEventListenerOnce, {once: true})
    this.globalEventTarget.addEventListener(`${this.namespace}webrtc-awareness-change`, this.awarenessChangeEventListenerOnce, {once: true})
    this.globalEventTarget.addEventListener(`${this.namespace}websocket-awareness-update`, this.awarenessChangeEventListenerOnce, {once: true})
    this.globalEventTarget.addEventListener(`${this.namespace}webrtc-awareness-update`, this.awarenessChangeEventListenerOnce, {once: true})
    this.globalEventTarget.addEventListener(`${this.namespace}matter-bodies-observe`, this.bodiesObserveEventListener)
    this.globalEventTarget.addEventListener(`${this.namespace}matter-set-body`, this.setBodyEventListener)
    this.globalEventTarget.addEventListener(`${this.namespace}matter-remove-body`, this.removeBodyEventListener)
    if (this.isConnected) this.connectedCallbackOnce()
  }

  connectedCallbackOnce () {
    this.dispatchEvent(new CustomEvent(`${this.namespace}doc`, {
      detail: {
        command: 'getMap',
        arguments: ['matter-bodies'],
        observe: `${this.namespace}matter-bodies-observe`,
        observeDeep: true,
        resolve: this.yMapResolve
      },
      bubbles: true,
      cancelable: true,
      composed: true
    }))
    this.connectedCallbackOnce = () => {}
  }

  disconnectedCallback () {
    this.globalEventTarget.removeEventListener(`${this.namespace}websocket-awareness-change`, this.awarenessChangeEventListenerOnce)
    this.globalEventTarget.removeEventListener(`${this.namespace}webrtc-awareness-change`, this.awarenessChangeEventListenerOnce)
    this.globalEventTarget.removeEventListener(`${this.namespace}websocket-awareness-update`, this.awarenessChangeEventListenerOnce)
    this.globalEventTarget.removeEventListener(`${this.namespace}webrtc-awareness-update`, this.awarenessChangeEventListenerOnce)
    this.globalEventTarget.removeEventListener(`${this.namespace}matter-bodies-observe`, this.bodiesObserveEventListener)
    this.globalEventTarget.removeEventListener(`${this.namespace}matter-set-body`, this.setBodyEventListener)
    this.globalEventTarget.removeEventListener(`${this.namespace}matter-remove-body`, this.removeBodyEventListener)
  }

  /**
   * The namespace is prepended to the custom event names
   * priority of value appliance: options, attribute
   *
   * @param {string} value
   */
  set namespace (value) {
    if (value) this.setAttribute('namespace', value)
  }

  /**
   * @return {string}
   */
  get namespace () {
    // @ts-ignore
    return this.getAttribute('namespace')
  }

  get globalEventTarget () {
    // @ts-ignore
    return this._globalEventTarget || (this._globalEventTarget = self.Environment?.activeRoute || document.body)
  }
}
