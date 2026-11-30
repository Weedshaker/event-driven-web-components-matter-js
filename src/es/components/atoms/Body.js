// @ts-check
/* global self */

/**
 * origin of the web component. Depends on the factory, default: preset
 @typedef {'yjs' | 'event' | 'preset'} origin
*/

/**
 * Constructor options
 @typedef {{
  namespace?: string, // namespace the events dispatched
  bid?: string, // every class is going to possess a unique bid,
  uid?: string, // every client is going to possess a unique uid,
  origin?: origin,
  accuracy?: {
    position: number,
    rotation: number // max accuracy for rotation is 2, this is capped by src/es/components/controllers/MatterWebWorker.js mapBodyToYjsMatterBody to avoid -0.00 not matching 0.00
  } // the fixedTo rounding on css transition values
 }} options
*/

import { Intersection } from '../prototypes/Intersection.js' // new IntersectionObserver controlling attribute 'intersecting'

/**
 * a uuid can start with alphanumeric char but dom query selector needs an alphabetic first char.
 * 
 * @type {string}
 */
export const bodySelectorNamespace = 'b_'

/**
 * Body is the web component container for any type of html content and reflecting the physics of matter.js
 * Web Component Body does:
 *  - command class Matter regarding physics (../controllers/Matter.js) by dispatching Events: matter-add-body, matter-remove-body, matter-command-body
 *  - command class Matter regarding physics drag (../controllers/Matter.js) by dispatching Events: wc-body-pointer-down, wc-body-pointer-move, wc-body-pointer-up
 *  - command class Bodies regarding yjs CRDT synchronization (../controllers/Bodies.js) by dispatching Events: yjs-matter-set-body, yjs-matter-remove-body
 *  - reflect physics from Event: matter-bodies, dispatched by class Matter (../controllers/Matter.js), through CSS by the matter-body coordinates (transform: translate3d(x, y, rotate))
 *
 * @export
 * @function Body
 * @param {CustomElementConstructor} ChosenHTMLElement
 * @return {CustomElementConstructor | *}
 */
export default class Body extends Intersection() {
  #observing = true
  static get observedAttributes () {
    return [
      'bid', // is a read only value after initialization
      'uid', // is a read only value after initialization
      'collision-filter-category', // controls collision categories, allowed collisions, and group-based collision overrides. default: { category: 0x0001, mask: 0xFFFFFFFF, group: 0 }
      'collision-filter-group', // number
      'collision-filter-mask', // number
      'data-height', // number (required for 'rectangle')
      'data-radius', // number (required for 'circle' and 'polygon')
      'data-polygon', // string (required for 'polygon')
      'data-width', // number (required for 'rectangle')
      'data-x', // number (position coordinate)
      'data-y', // number (position coordinate)
      'density', // a number that defines the density of the body (mass per unit area)
      'friction-air', // a number that defines the air friction of the body (air resistance). A value of 0 means the body will never slow as it moves through space
      'friction-static', // a number that controls static friction: how much resistance an object has when another object tries to make it slide while it's at rest
      'friction', // a number that defines the friction of the body. The value is always positive and is in the range (0, 1)
      'inertia', // how difficult it is for an object to rotate
      'is-sensor', // a flag that indicates whether a body is a sensor. Sensor triggers collision events, but doesn't react with colliding body physically
      'is-static', // boolean by hasAttribute
      'mass', // a number that defines the mass of the body
      'restitution', // a number that defines the restitution (elasticity) of the body. The value is always positive and is in the range (0, 1
      'timeScale', // controls the speed of time for an individual physics body
      'type' // 'circle' | 'polygon' | 'rectangle'
    ]
  }

  /**
   * maps matter.js compatible object key with web component host attribute name
   * option === true is for https://brm.io/matter-js/docs/classes/Bodies.html create funcs option
   * 
   * @type {{key: string, name: string, type: 'number' | 'string' | 'boolean', option?: boolean}[]}
   */
  static #attributeObjectMapping = [
    {
      key: 'collisionFilter.category',
      name: 'collision-filter-category',
      type: 'number',
      option: true
    },
    {
      key: 'collisionFilter.mask',
      name: 'collision-filter-mask',
      type: 'number',
      option: true
    },
    {
      key: 'collisionFilter.group',
      name: 'collision-filter-group',
      type: 'number',
      option: true
    },
    {
      key: 'density',
      name: 'density',
      type: 'number',
      option: true
    },
    {
      key: 'frictionAir',
      name: 'friction-air',
      type: 'number',
      option: true
    },
    {
      key: 'frictionStatic',
      name: 'friction-static',
      type: 'number',
      option: true
    },
    {
      key: 'friction',
      name: 'friction',
      type: 'number',
      option: true
    },
    {
      key: 'inertia',
      name: 'inertia',
      type: 'number',
      option: true
    },
    {
      key: 'isSensor',
      name: 'is-sensor',
      type: 'boolean',
      option: true
    },
    {
      key: 'isStatic',
      name: 'is-static',
      type: 'boolean',
      option: true
    },
    {
      key: 'mass',
      name: 'mass',
      type: 'number',
      option: true
    },
    {
      key: 'restitution',
      name: 'restitution',
      type: 'number',
      option: true
    },
    {
      key: 'timeScale',
      name: 'time-scale',
      type: 'number',
      option: true
    },
    {
      key: 'height',
      name: 'data-height',
      type: 'number'
    },
    {
      key: 'radius',
      name: 'data-radius',
      type: 'number'
    },
    {
      key: 'polygon',
      name: 'data-polygon',
      type: 'string'
    },
    {
      key: 'width',
      name: 'data-width',
      type: 'number'
    },
    {
      key: 'position.x',
      name: 'data-x',
      type: 'number'
    },
    {
      key: 'position.y',
      name: 'data-y',
      type: 'number'
    },
    {
      key: 'type',
      name: 'type',
      type: 'string'
    },
    {
      key: 'origin',
      name: 'origin',
      type: 'string'
    },
    {
      key: 'ctrl.uid',
      name: 'uid',
      type: 'string'
    },
    {
      key: 'ctrl.userControlled',
      name: 'user-controlled',
      type: 'boolean'
    }
  ]

  /** @type {HTMLElement | null} */
  #parentElement = null
  
  /**
   * Creates an instance of Body. The constructor will be called for every custom element using this class when initially created.
   *
   * @param {options} [options = {namespace=undefined, bid=undefined, uid=undefined, accuracy=undefined, origin=undefined}]
   * @param {*} args
   */
  constructor (options = { namespace: undefined, bid: undefined, uid: undefined, accuracy: undefined, origin: undefined }, ...args) {
    super({ intersectionObserverInit: {rootMargin: '0px 0px 0px 0px'} }, ...args)

    // set attribute namespace
    if (options.namespace) this.namespace = options.namespace
    else if (!this.namespace) this.namespace = 'wc-body-'
    
    // unique body id used to identify at yjs and matter.js
    if (options.bid) this.bid = options.bid

    // unique client id used to identify at MatterBodies.js who controls the body as well as at WcBodies.js who can add and remove a wc
    if (options.uid) this.uid = options.uid
    
    // the bodies origin, usually set by the factory
    if (options.origin) this.origin = options.origin
    else if (!this.origin) this.origin = 'preset'

    // The accuracy for the css number values at transform translate3d toFixed
    // change accuracy to make less calls to MatterBodies.js yjs network
    if (options.accuracy) this.accuracy = options.accuracy
    else if (!this.accuracy) this.accuracy = this.hasAttribute('accuracy')
      ? JSON.parse(this.getAttribute('accuracy'))
      : {
        position: 1,
        rotation: 2
      }

    // update the css according to the matter.js physics. Also inform through yjs crdt about the changed state as well as when the body starts sleeping
    this.matterBodyEventListener = (event, sleepStart = false) => {
      event.stopPropagation()
      const body = event.detail.body
      let initiateDoOnIntersectionOnce = () => {
        initiateDoOnIntersectionOnce = () => {}
        this.doOnIntersection = () => {
          this.dispatchEvent(new CustomEvent(this.getAttribute('yjs-matter-set-body') || 'yjs-matter-set-body', {
            detail: {
              /** @type {import('../controllers/MatterBodies.js').MatterBody} */
              body
            },
            bubbles: true,
            cancelable: true,
            composed: true
          }))
          this.doOnIntersection = null
        }
        // trigger the dispatch when attribute intersecting or attribute self, in both cases we want to inform yjs crdt about the changes
        if (this.hasAttribute('intersecting') || (body.ctrl.userControlled && body.ctrl.uid === this.uid)) this.doOnIntersection()
      }
      if (sleepStart) initiateDoOnIntersectionOnce()
      /*
      // NOTE: transform has better performance than top and left props
      top: ${body.position.y - this.getAttribute('data-height-center')}px;
      left: ${body.position.x - this.getAttribute('data-width-center')}px;
      transform: rotate(${body.angle}rad);
      */
      // NOTE: translate3d is more likely to be handed to gpu than just translate
      const textContent = /* css */`:host {transform: translate3d(${(body.position.x - this.getAttribute('data-width-center')).toFixed(this.accuracy.position)}px, ${(body.position.y - this.getAttribute('data-height-center')).toFixed(this.accuracy.position)}px, 0) rotate(${body.angle.toFixed(this.accuracy.rotation)}rad);}`
      if (textContent !== this.customStyle.textContent) {
        this.customStyle.textContent = textContent
        initiateDoOnIntersectionOnce()
      }
    }

    // inform about the last change when body started sleeping
    this.matterSleepStartEventListener = event => {
      this.setAttribute('is-sleeping', '')
      this.matterBodyEventListener(event, true)
    }
    this.matterSleepEndEventListener = event => this.removeAttribute('is-sleeping')

    this.pointerdownEventListener = event => {
      this.setPointerCapture(event.pointerId)
      this.dispatchEvent(new CustomEvent(`${this.namespace}pointer-down`, {
        detail: {
          bid: this.bid || '',
          position: {x: event.clientX, y: event.clientY}
        },
        bubbles: true,
        cancelable: true,
        composed: true
      }))
    }
    this.pointermoveEventListener = event => {
      if (!this.hasPointerCapture(event.pointerId)) return
      this.dispatchEvent(new CustomEvent(`${this.namespace}pointer-move`, {
        detail: {
          position: {x: event.clientX, y: event.clientY}
        },
        bubbles: true,
        cancelable: true,
        composed: true
      }))
    }
    this.pointerupEventListener = event => {
      this.dispatchEvent(new CustomEvent(`${this.namespace}pointer-up`, {
        bubbles: true,
        cancelable: true,
        composed: true
      }))
      if (this.hasPointerCapture(event.pointerId)) this.releasePointerCapture(event.pointerId)
    }
  }

  connectedCallback () {
    // keep this reference for dispatching when disconnected
    if (this.isConnected) this.#parentElement = this.parentElement
    if (this.shouldRenderCSS()) this.renderCSS()
    if (this.shouldRenderHTML()) this.renderHTML()
    if (this.hasAttribute('user-controlled') && this.origin === 'preset') {
      this.addEventListener('pointerdown', this.pointerdownEventListener)
      this.addEventListener('pointermove', this.pointermoveEventListener)
      this.addEventListener('pointerup', this.pointerupEventListener)
    } else {
      super.connectedCallback() // start intersection observer
    }
    this.addBody()
  }

  disconnectedCallback () {
    if (this.hasAttribute('user-controlled') && this.origin === 'preset') {
      this.removeEventListener('pointerdown', this.pointerdownEventListener)
      this.removeEventListener('pointermove', this.pointermoveEventListener)
      this.removeEventListener('pointerup', this.pointerupEventListener)
    } else {
      super.disconnectedCallback()
    }
    this.removeBody()
  }

  attributeChangedCallback (name, oldValue, newValue) {
    if (!this.#observing) return
    // todo: observedAttributes changed, destroy old matter body and make a new one with current position, angle, velocity, angularVelocity
    // todo: dispatch matter modify + prop; collect all with requestAnimationFrame for multiple attr changes
    // freeze bid and uid after initialization
    if (['bid', 'uid'].includes(name) && oldValue) {
      this.#observing = false
      this.setAttribute(name, oldValue)
      this.#observing = true
    } else if (name === 'is-static') {
      //this.body.then(body => (body.isStatic = this.isStatic()))
    } else if (name === 'data-width' || name === 'data-height') {
      this.setAttribute('data-width-center', (this.getAttribute('data-width') / 2).toFixed(this.accuracy.rotation))
      this.setAttribute('data-height-center', (this.getAttribute('data-height') / 2).toFixed(this.accuracy.rotation))
    } else if (name === 'data-radius') {
      this.setAttribute('data-width-center', Number(this.getAttribute('data-radius')).toFixed(this.accuracy.rotation))
      this.setAttribute('data-height-center', Number(this.getAttribute('data-radius')).toFixed(this.accuracy.rotation))
    }
  }

  intersectionCallback (entries, observer) {
    if (this.areEntriesIntersecting(entries)) {
      this.setAttribute('intersecting', '')
      if (this.doOnIntersection) this.doOnIntersection()
      return
    }
    this.removeAttribute('intersecting')
  }

  /**
  * evaluates if a render is necessary
  *
  * @return {boolean}
  */
  shouldRenderCSS () {
    return !this.root.querySelector(`${this.cssSelector} > style[_css]`)
  }

  /**
   * evaluates if a render is necessary
   *
   * @return {boolean}
   */
  shouldRenderHTML () {
    return !this.section
  }

  /**
  * renders the css
  *
  * @return {void}
  */
  renderCSS () {
    this.css = /* css */`
      :host, :host * {
        -webkit-user-drag: none;
        user-select: none;
      }
      :host([has-error]) {
        color: red;
      }
      :host(:not([intersecting]):not([user-controlled])) > section {
        display: none;
      }
      :host([user-controlled]) {
        cursor: ${this.getAttribute('cursor') ? this.getAttribute('cursor') : 'var(--cursor, move)'};
        transition: none;
      }
      :host(:not([is-sleeping]):not([is-static])) {
        will-change: transform;
      }
      :host {
        /* expl.: --height: attr(data-height px); is not supported by firefox 138 */
        --height: ${this.getAttribute('data-height')}px;
        --width: ${this.getAttribute('data-width')}px;
        --radius: ${this.getAttribute('data-radius')}px;
        opacity: var(--opacity, 1);
        position: ${this.getAttribute('position') ? this.getAttribute('position') : 'var(--position, absolute)'};
        transform-origin: center;
        transform: translate3d(${this.getAttribute('data-x')}px, ${this.getAttribute('data-y')}px, 0);
        transition: transform 50ms ease-out;
      }
      :host > section {
        background: ${this.getAttribute('background') ? this.getAttribute('background') : 'var(--background, #111)'};
      }
      :host([type=rectangle]) > section {
        height: var(--height);
        width: var(--width);
      }
      :host(:where([type=circle], [type=polygon])) > section {
        height: calc(var(--radius) * 2);
        width: calc(var(--radius) * 2);
      }
      :host([type=circle]) > section {
        clip-path: circle(50%);
      }
      :host([type=polygon]) > section {
        clip-path: polygon(${this.getAttribute('data-polygon')}); /* not every browser supports using attr() as raw-string */
      }
    `
  }

  /**
   * Render HTML
   * @returns Promise<void>
   */
  renderHTML () {
    this.html = /* html */`<section></section>`
    this.html = this.customStyle
    this.copyPropertiesToAttributes()
  }

  copyPropertiesToAttributes () {
    const bodyBoundingClientRect = this.getBoundingClientRect()
    if (!this.hasAttribute('data-x')) this.setAttribute('data-x', bodyBoundingClientRect.x)
    if (!this.hasAttribute('data-y')) this.setAttribute('data-y', bodyBoundingClientRect.y)
    if (this.getAttribute('type') === 'rectangle' && bodyBoundingClientRect.width && bodyBoundingClientRect.height) {
      if (!this.hasAttribute('data-width')) this.setAttribute('data-width', bodyBoundingClientRect.width.toFixed(this.accuracy.rotation))
      if (!this.hasAttribute('data-height')) this.setAttribute('data-height', bodyBoundingClientRect.height.toFixed(this.accuracy.rotation))
    } else if ((this.getAttribute('type') === 'circle' || this.getAttribute('type') === 'polygon') && (bodyBoundingClientRect.width || bodyBoundingClientRect.height)) {
      if (!this.hasAttribute('data-radius')) this.setAttribute('data-radius', ((bodyBoundingClientRect.width || bodyBoundingClientRect.height) / 2).toFixed(this.accuracy))
    }
  }

  addBody () {
    // TODO: next continue: WcBodies.js
    new Promise(resolve => this.dispatchEvent(new CustomEvent(this.getAttribute('yjs-wc-add-body') || 'yjs-wc-add-body', {
      detail: {
        bid: this.bid,
        body: Body.attributesToObject(this),
        origin: this.origin,
        resolve
      },
      bubbles: true,
      cancelable: true,
      composed: true
    }))).then(({bid, uid}) => {
      this.bid = bid
      this.uid = uid
      this.globalEventTarget.addEventListener(`${this.getAttribute('matter-body') || 'matter-body'}-${bid}`, this.matterBodyEventListener)
      this.globalEventTarget.addEventListener(`${this.getAttribute('matter-sleep-start-body') || 'matter-sleep-start-body'}-${bid}`, this.matterSleepStartEventListener)
      this.globalEventTarget.addEventListener(`${this.getAttribute('matter-sleep-end-body') || 'matter-sleep-end-body'}-${bid}`, this.matterSleepEndEventListener)
      // the dispatch must be after rendering
      const {args, method, error, vertexSets, radius} = Body.getMatterMethodAndArgs(this)
      if (error) {
        console.warn((this.section.textContent = error), this)
        this.setAttribute('has-error', '')
      } else {
        this.removeAttribute('has-error')
      }
      this.globalEventTarget.addEventListener(`${this.getAttribute('matter-added-body') || 'matter-added-body'}-${bid}`, event => {
        // expect matter to answer with the actual body center calculated from bounds.min before rotation
        const x = event.detail.center.x.toFixed(this.accuracy.position)
        const y = event.detail.center.y.toFixed(this.accuracy.position)
        this.setAttribute('data-width-center', x)
        this.setAttribute('data-height-center', y)
        this.css = /* css */`
          :host {
            transform-origin: ${x}px ${y}px;
          }
        `
      }, {once: true})
      this.dispatchEvent(new CustomEvent(this.getAttribute('matter-add-body') || 'matter-add-body', {
        detail: {
          args,
          bid,
          method,
          vertexSets,
          radius
        },
        bubbles: true,
        cancelable: true,
        composed: true
      }))
    })
  }

  removeBody () {
    if (!this.#parentElement) return
    // TODO: make sure the disconnect takes place after connect, check is connected at connectedCallback addBody addEventlistener
    // must be dispatched from parentElement, since this element dies before it can dispatch
    // @ts-ignore
    new Promise(resolve => this.#parentElement.dispatchEvent(new CustomEvent(this.getAttribute('matter-remove-body') || 'matter-remove-body', {
      detail: {
        bid: this.bid,
        resolve
      },
      bubbles: true,
      cancelable: true,
      composed: true
    }))).then(({bid, uid}) => {
      this.globalEventTarget.removeEventListener(`${this.getAttribute('matter-body') || 'matter-body'}-${bid}`, this.matterBodyEventListener)
      this.globalEventTarget.removeEventListener(`${this.getAttribute('matter-sleep-start-body') || 'matter-sleep-start-body'}-${bid}`, this.matterSleepStartEventListener)
      this.globalEventTarget.removeEventListener(`${this.getAttribute('matter-sleep-end-body') || 'matter-sleep-end-body'}-${bid}`, this.matterSleepEndEventListener)
      // @ts-ignore
      this.#parentElement.dispatchEvent(new CustomEvent(this.getAttribute('yjs-wc-remove-body') || 'yjs-wc-remove-body', {
        detail: {
          bid,
          origin: this.origin
        },
        bubbles: true,
        cancelable: true,
        composed: true
      }))
      // TODO: (the below only removes body on yjs-matter-remove-body also do yjs-wc-remove-body to control factory [add-body has to be done as well], then check the clearing of both yMap's)
      // TODO: doe this logic src/es/components/controllers/MatterBodies.js.removeBodyEventListener here at one place
      // @ts-ignore
      this.#parentElement.dispatchEvent(new CustomEvent(this.getAttribute('yjs-matter-remove-body') || 'yjs-matter-remove-body', {
        detail: {
          bid: this.bid,
          origin: this.origin
        },
        bubbles: true,
        cancelable: true,
        composed: true
      }))
    })
  }

  /**
   * Collect all the WcBody properties from attributes and put it into a matter.js compatible object
   * 
   * @static
   * @param {Body} webComponent
   * @param {boolean} [onlyOptions=false]
   * @returns {import('../controllers/WcBodies.js').WcBody | import('../controllers/MatterWebWorker.js').MatterBodyOptions}
   */
  static attributesToObject (webComponent, onlyOptions = false) {
    // collect the matter body type options: https://brm.io/matter-js/docs/classes/Bodies.html
    /** @type {import('../controllers/WcBodies.js').WcBody | import('../controllers/MatterWebWorker.js').MatterBodyOptions} */
    // @ts-ignore
    const obj = {}
    Body.#attributeObjectMapping.forEach(({key, name, type, option}) => {
      if (onlyOptions && !option) return
      if (type === 'boolean' || webComponent.hasAttribute(name) || webComponent.hasOwnProperty(name)) {
        key.split('.').reduce((acc, key, index, arr) => {
          if (acc[key]) return acc[key]
          if (index === arr.length - 1) {
            const value = type === 'boolean' ? webComponent.hasAttribute(name) : (webComponent[name] || webComponent.getAttribute(name))
            acc[key] = type === 'number'
              ? Number(value)
              : type === 'string'
                ? value || ''
                : value
          } else {
            acc[key] = {}
          }
          return acc[key]
        }, obj)
      }
    })
    return obj
  }

  /**
   * Set all the WcBody properties to webComponent attributes
   * 
   * @static
   * @param {Body} webComponent
   * @param {import('../controllers/WcBodies.js').WcBody | import('../controllers/MatterWebWorker.js').MatterBodyOptions} obj
   * @param {boolean} [overwrite=false]
   * @returns {void}
   */
  static objectToAttributes (webComponent, obj, overwrite = false) {
    const flattenObj = (obj, prefix = '') => Object.keys(obj).reduce((acc, key) => {
      const path = prefix ? `${prefix}.${key}` : key
      if (typeof obj[key] === 'object' && !Array.isArray(obj[key])) {
        acc.push(...flattenObj(obj[key], path))
      } else {
        // @ts-ignore
        acc.push([path, obj[key]])
      }
      return acc
    }, [])
    flattenObj(obj).forEach(keyValue => {
      let map
      if ((map = Body.#attributeObjectMapping.find(map => map.key === keyValue[0]))) {
        if (map.type === 'boolean') {
          if (keyValue[1]) {
            webComponent.setAttribute(map.name, '')
          } else {
            webComponent.removeAttribute(map.name)
          }
        } else if (overwrite || webComponent.getAttribute(map.name) === null) {
          webComponent.setAttribute(map.name, keyValue[1])
        }
      }
    })
  }

  /**
   * Create the method call to create a matter.js body: https://www.brm.io/matter-js/docs/classes/Bodies.html
   * 
   * @param {Body} webComponent
   * @return {{
   *  args: [number, number, number, number, any] | [number, number, number, any] | [number, number, {x: number, y: number}[], any],
   *  method: string,
   *  error: null,
   *  vertexSets?: {x: number, y: number}[],
   *  radius?: number
   * } | {args: null, method: null, error: string, vertexSets?: {x: number, y: number}[], radius?: number}}
   */
  static getMatterMethodAndArgs (webComponent) {
    if (!webComponent.hasAttribute('type')) return {args: null, method: null, error: 'type of shape missing. See https://www.brm.io/matter-js/docs/classes/Bodies.html + src/es/components/controllers/WcBodies.js typedef WcBody types: "circle" | "polygon" | "rectangle" is required'}
    const getOptions = () => {
      // custom properties
      // IMPORTANT: don't change initial angle, otherwise the center calculation is going to be off
      return {
        bid: webComponent.bid || '', // have bid on matter body for making event.data.bodies delivered from web worker matter digestible
        ctrl: { // todo: does not belong here to be sent to matter.js (first do wc-factory)
          uid: webComponent.uid || '',
          userControlled: webComponent.hasAttribute('user-controlled')
        },
        collisions: [],
        ...Body.attributesToObject(webComponent, true)
      }
    }
    switch (webComponent.getAttribute('type')) {
      // TODO:  fix circle (circle has no data-width/height so do the css) and do the other shapes plus all data-attributes
      case 'circle':
        if (!webComponent.hasAttribute('data-radius')) return {args: null, method: null, error: 'Radius of circle is missing. See https://www.brm.io/matter-js/docs/classes/Bodies.html + src/es/components/controllers/WcBodies.js typedef WcBody'}
        return {
          args: [
            Number(webComponent.getAttribute('data-x') || 0) + Number(webComponent.getAttribute('data-radius')), // matter.js will use the coordinates for center of body but here we do adjust for top/left
            Number(webComponent.getAttribute('data-y') || 0) + Number(webComponent.getAttribute('data-radius')), // matter.js will use the coordinates for center of body but here we do adjust for top/left
            Number(webComponent.getAttribute('data-radius')),
            getOptions()
          ],
          method: 'circle',
          error: null
        }
      case 'polygon':
        if (!webComponent.hasAttribute('data-radius') || !webComponent.hasAttribute('data-polygon')) return {args: null, method: null, error: 'Radius or polygon of polygon are missing. See https://www.brm.io/matter-js/docs/classes/Bodies.html + src/es/components/controllers/WcBodies.js typedef WcBody'}
        webComponent.setAttribute('data-width-center', 0)
        webComponent.setAttribute('data-height-center', 0)
        const vertexSets = Body.clipPathToVertexSets(webComponent.getAttribute('data-polygon'), webComponent.getAttribute('data-radius'))
        return {
          args: [
            Number(webComponent.getAttribute('data-x') || 0) + Number(webComponent.getAttribute('data-radius')), // matter.js will use the coordinates for center of body but here we do adjust for top/left
            Number(webComponent.getAttribute('data-y') || 0) + Number(webComponent.getAttribute('data-radius')), // matter.js will use the coordinates for center of body but here we do adjust for top/left
            vertexSets,
            getOptions()
          ],
          method: 'fromVertices', // here fromVertices will be used, since fromVertices is closer to css polygon than just a simple matter.polygon
          vertexSets, // are used to calculate the center of the body
          radius: Number(webComponent.getAttribute('data-radius')), // is used to calculate the center of the body
          error: null
        }
      case 'rectangle':
        if (!webComponent.hasAttribute('data-width') || !webComponent.hasAttribute('data-height')) return {args: null, method: null, error: 'Width or height of rectangle are missing. See https://www.brm.io/matter-js/docs/classes/Bodies.html + src/es/components/controllers/WcBodies.js typedef WcBody'}
        return {
          args: [
            Number(webComponent.getAttribute('data-x') || 0) + Number(webComponent.getAttribute('data-width-center')), // matter.js will use the coordinates for center of body but here we do adjust for top/left
            Number(webComponent.getAttribute('data-y') || 0) + Number(webComponent.getAttribute('data-height-center')), // matter.js will use the coordinates for center of body but here we do adjust for top/left
            Number(webComponent.getAttribute('data-width')),
            Number(webComponent.getAttribute('data-height')),
            getOptions()
          ],
          method: 'rectangle',
          error: null
        }
    }
    return {args: null, method: null, error: 'type of shape not of types: "circle" | "polygon" | "rectangle". See https://www.brm.io/matter-js/docs/classes/Bodies.html + src/es/components/controllers/WcBodies.js typedef WcBody'}
  }

  /**
   * Convert a css "clip-path: polygon" - string to x, y coordinate pairs
   * 
   * @static
   * @param {string} clipPath
   * @param {number} radius
   * @returns {{ x: number; y: number; }[]}
   */
  static clipPathToVertexSets (clipPath, radius) {
    radius = Number(radius)
    const num = '(-?\\d*\\.?\\d+)%?'
    return [...clipPath.matchAll(new RegExp(`${num}\\s+${num}`, 'g'))].map(([, x, y]) => ({
      x: (parseFloat(x) - 50) * radius / 50,
      y: (parseFloat(y) - 50) * radius / 50
    }))
  }

  get section () {
    return this.root.querySelector('section')
  }

  get customStyle () {
    return (
      this._customStyle ||
        (this._customStyle = (() => {
          const style = document.createElement('style')
          style.setAttribute('protected', 'true')
          return style
        })())
    )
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

  /**
   * The body id (bid) is the unique reference for this body used throughout the whole application from yjs CRDT until matter.js
   *
   * @param {string} value
   */
  set bid (value) {
    if (!this.bid) this.setAttribute('bid', value)
  }

  /**
   * @return {string}
   */
  get bid () {
    // @ts-ignore
    return this.getAttribute('bid')
  }

  /**
   * The bodies client id (uid) is the unique reference for this client used to evaluate ctrl options
   *
   * @param {string} value
   */
  set uid (value) {
    if (!this.uid) this.setAttribute('uid', value)
  }

  /**
   * @return {string}
   */
  get uid () {
    // @ts-ignore
    return this.getAttribute('uid')
  }

  /**
   * The body origin is set by it's creator
   *
   * @param {origin} value
   */
  set origin (value) {
    if (value) this.setAttribute('origin', value)
  }

  /**
   * @return {origin}
   */
  get origin () {
    // @ts-ignore
    return this.getAttribute('origin')
  }

  get globalEventTarget () {
    // @ts-ignore
    return this._globalEventTarget || (this._globalEventTarget = self.Environment?.activeRoute || document.body)
  }
}
