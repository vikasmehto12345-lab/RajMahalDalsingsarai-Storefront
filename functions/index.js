"use strict";

const {onCall, HttpsError} = require("firebase-functions/v2/https");
const {setGlobalOptions} = require("firebase-functions/v2");
const admin = require("firebase-admin");

admin.initializeApp();
setGlobalOptions({region: "us-central1", maxInstances: 10});

const db = admin.database();
const productsRef = db.ref("products");
const profilesRef = db.ref("profiles");
const adminUidsRef = db.ref("adminUids");
const ordersRef = db.ref("orders");

const SAMPLE_PRODUCTS = [
  {
    id: "PRD-101", sku: "RM-SH-101", category: "Men's Shirts",
    name: "Royal Oxford Cotton Shirt", brand: "Raj Mahal Signature",
    price: 699, stock: 18, fabric: "100% Cotton",
    sizes: ["S", "M", "L", "XL", "XXL"],
    image: "https://images.unsplash.com/photo-1596755094514-f87e34085b2c?auto=format&fit=crop&w=700&q=80",
    description: "A versatile cotton shirt for festive gatherings and everyday wear."
  },
  {
    id: "PRD-102", sku: "RM-SR-102", category: "Women's Sarees",
    name: "Banarasi Zari Silk Saree", brand: "Kashi Kala Weaves",
    price: 1499, stock: 12, fabric: "Banarasi Silk",
    sizes: ["Free Size"],
    image: "https://images.unsplash.com/photo-1610030469983-98e550d6193c?auto=format&fit=crop&w=700&q=80",
    description: "A festive saree inspired by classic Banarasi weaving."
  },
  {
    id: "PRD-103", sku: "RM-JN-103", category: "Men's Jeans",
    name: "Stretch Dark Indigo Jeans", brand: "Denim Craft India",
    price: 899, stock: 22, fabric: "Cotton blend",
    sizes: ["30", "32", "34", "36"],
    image: "https://images.unsplash.com/photo-1542272604-787c3835535d?auto=format&fit=crop&w=700&q=80",
    description: "Classic dark denim with a comfortable everyday fit."
  },
  {
    id: "PRD-104", sku: "RM-KT-104", category: "Women's Kurtis",
    name: "Chikankari Anarkali Suit", brand: "Noor-e-Awadh",
    price: 799, stock: 15, fabric: "Georgette",
    sizes: ["S", "M", "L", "XL"],
    image: "https://images.unsplash.com/photo-1583391733956-6c78276477e2?auto=format&fit=crop&w=700&q=80",
    description: "A graceful Anarkali-inspired style with delicate detailing."
  },
  {
    id: "PRD-105", sku: "RM-ET-105", category: "Men's Ethnic Wear",
    name: "Festive Jacquard Kurta Set", brand: "Raj Mahal Royal",
    price: 1199, stock: 5, fabric: "Silk Jacquard",
    sizes: ["M", "L", "XL"],
    image: "https://images.unsplash.com/photo-1597983073493-88cd35cf93b0?auto=format&fit=crop&w=700&q=80",
    description: "A celebratory kurta set for weddings and special occasions."
  },
  {
    id: "PRD-106", sku: "RM-KD-106", category: "Kids Wear",
    name: "Kids Festive Kurta Combo", brand: "Little Nawabs",
    price: 549, stock: 14, fabric: "Cotton blend",
    sizes: ["2-4 Yrs", "5-7 Yrs", "8-10 Yrs"],
    image: "https://images.unsplash.com/photo-1519238263530-99bdd11df2ea?auto=format&fit=crop&w=700&q=80",
    description: "A comfortable festive outfit for the little ones."
  }
];

function requireUser(request) {
  if (!request.auth) {
    throw new HttpsError("unauthenticated", "Sign in to continue.");
  }
  return request.auth;
}

async function requireAdmin(uid) {
  const account = await admin.auth().getUser(uid);
  if (!account.emailVerified) {
    throw new HttpsError("failed-precondition", "Verify the owner email before using seller tools.");
  }
  const snapshot = await adminUidsRef.child(uid).get();
  if (snapshot.val() !== true) {
    throw new HttpsError("permission-denied", "Seller access is not enabled for this account.");
  }
}

function cleanString(value, label, maxLength, required = true) {
  if (typeof value !== "string") {
    if (!required && value == null) return "";
    throw new HttpsError("invalid-argument", `${label} must be text.`);
  }
  const result = value.trim();
  if ((required && !result) || result.length > maxLength) {
    throw new HttpsError("invalid-argument", `${label} is invalid.`);
  }
  return result;
}

function validProductId(id) {
  return typeof id === "string" && /^[A-Za-z0-9_-]{1,80}$/.test(id);
}

exports.getMyRole = onCall(async (request) => {
  const user = requireUser(request);
  const adminSnapshot = await adminUidsRef.child(user.uid).get();
  return {isAdmin: adminSnapshot.val() === true && user.token.email_verified === true};
});

exports.seedCatalog = onCall(async (request) => {
  const user = requireUser(request);
  await requireAdmin(user.uid);
  const snapshot = await productsRef.get();
  if (snapshot.exists()) {
    throw new HttpsError("already-exists", "The catalog already contains products.");
  }
  const now = Date.now();
  const seed = Object.fromEntries(SAMPLE_PRODUCTS.map((product) => [
    product.id,
    {...product, active: true, createdAt: now, updatedAt: now}
  ]));
  await productsRef.set(seed);
  return {count: SAMPLE_PRODUCTS.length};
});

exports.importLegacyCatalog = onCall(async (request) => {
  const user = requireUser(request);
  await requireAdmin(user.uid);
  const current = await productsRef.get();
  if (current.exists()) {
    throw new HttpsError("already-exists", "The catalog already contains products.");
  }
  const legacy = await db.ref("rajmahal_v2/products").get();
  if (!legacy.exists()) {
    throw new HttpsError("not-found", "No legacy product catalog was found.");
  }
  const now = Date.now();
  const products = {};
  legacy.forEach((child) => {
    const source = child.val() || {};
    const id = validProductId(child.key) ? child.key : productsRef.push().key;
    const price = Number(source.price);
    const stock = Number(source.stock);
    if (!source.name || !source.brand || !source.category ||
        !Number.isSafeInteger(price) || price < 1 ||
        !Number.isSafeInteger(stock) || stock < 0 ||
        typeof source.image !== "string" || !/^https:\/\//i.test(source.image)) {
      return;
    }
    let sizes = Array.isArray(source.sizes) ? source.sizes : ["Free Size"];
    sizes = sizes.slice(0, 20).filter((size) => typeof size === "string" && size.trim().length <= 30);
    products[id] = {
      id,
      sku: typeof source.sku === "string" ? source.sku.slice(0, 80) : id,
      name: String(source.name).slice(0, 120),
      brand: String(source.brand).slice(0, 100),
      category: String(source.category).replaceAll("&amp;", "&").slice(0, 80),
      fabric: typeof source.fabric === "string" ? source.fabric.slice(0, 80) : "",
      description: typeof source.description === "string" ? source.description.slice(0, 1000) : "",
      image: source.image.slice(0, 1000),
      price,
      stock,
      sizes,
      active: true,
      createdAt: Number.isSafeInteger(source.timestamp) ? source.timestamp : now,
      updatedAt: now
    };
  });
  if (!Object.keys(products).length) {
    throw new HttpsError("failed-precondition", "No valid products were available to import.");
  }
  await productsRef.set(products);
  return {count: Object.keys(products).length};
});

exports.saveProduct = onCall(async (request) => {
  const user = requireUser(request);
  await requireAdmin(user.uid);
  const data = request.data || {};
  const productId = data.productId || productsRef.push().key;
  if (!validProductId(productId)) {
    throw new HttpsError("invalid-argument", "Product ID is invalid.");
  }
  const price = Number(data.price);
  const stock = Number(data.stock);
  if (!Number.isSafeInteger(price) || price < 1 || price > 1000000) {
    throw new HttpsError("invalid-argument", "Price must be a whole amount between ₹1 and ₹10,00,000.");
  }
  if (!Number.isSafeInteger(stock) || stock < 0 || stock > 100000) {
    throw new HttpsError("invalid-argument", "Stock is invalid.");
  }
  const existing = await productsRef.child(productId).get();
  const now = Date.now();
  const product = {
    id: productId,
    name: cleanString(data.name, "Name", 120),
    brand: cleanString(data.brand, "Brand", 100),
    category: cleanString(data.category, "Category", 80),
    fabric: cleanString(data.fabric, "Fabric", 80, false),
    description: cleanString(data.description, "Description", 1000),
    image: cleanString(data.image, "Image URL", 1000),
    price,
    stock,
    sizes: Array.isArray(data.sizes) ? data.sizes.slice(0, 20).map((size) => cleanString(size, "Size", 30)) : ["Free Size"],
    active: true,
    createdAt: existing.child("createdAt").val() || now,
    updatedAt: now
  };
  if (!/^https:\/\//i.test(product.image)) {
    throw new HttpsError("invalid-argument", "Product images must use HTTPS.");
  }
  await productsRef.child(productId).set(product);
  return {productId};
});

exports.deleteProduct = onCall(async (request) => {
  const user = requireUser(request);
  await requireAdmin(user.uid);
  const productId = request.data?.productId;
  if (!validProductId(productId)) {
    throw new HttpsError("invalid-argument", "Product ID is invalid.");
  }
  await productsRef.child(productId).remove();
  return {productId};
});

exports.createOrder = onCall({enforceAppCheck: true}, async (request) => {
  const user = requireUser(request);
  if (user.token.email_verified !== true) {
    throw new HttpsError("failed-precondition", "Verify your email before placing an order.");
  }
  const data = request.data || {};
  if (!Array.isArray(data.items) || data.items.length < 1 || data.items.length > 20) {
    throw new HttpsError("invalid-argument", "Cart contents are invalid.");
  }
  const profileSnapshot = await profilesRef.child(user.uid).get();
  const profile = profileSnapshot.val();
  if (!profile || !profile.name || !/^[6-9][0-9]{9}$/.test(profile.phone || "") ||
      !profile.address || !/^[0-9]{6}$/.test(profile.pincode || "")) {
    throw new HttpsError("failed-precondition", "Complete your delivery profile before ordering.");
  }

  const quantities = new Map();
  for (const item of data.items) {
    if (!validProductId(item?.productId) || !Number.isSafeInteger(item.qty) || item.qty < 1 || item.qty > 10) {
      throw new HttpsError("invalid-argument", "Cart item is invalid.");
    }
    const size = cleanString(item.size, "Size", 30);
    const current = quantities.get(item.productId) || {qty: 0, sizes: new Map()};
    current.qty += item.qty;
    current.sizes.set(size, (current.sizes.get(size) || 0) + item.qty);
    if (current.qty > 10) throw new HttpsError("invalid-argument", "Quantity per product cannot exceed 10.");
    quantities.set(item.productId, current);
  }

  const orderId = ordersRef.push().key;
  const now = Date.now();
  let failure = null;
  const result = await db.ref().transaction((root) => {
    failure = null;
    if (!root || !root.products) {
      failure = "The catalog is unavailable.";
      return;
    }
    const openOrders = Object.values(root.orders || {}).filter((order) =>
      order.customerUid === user.uid && ["awaiting_payment", "pending", "accepted"].includes(order.status)
    ).length;
    if (openOrders >= 5) {
      failure = "You already have several open orders. Contact the store before placing another.";
      return;
    }
    const entries = [];
    let total = 0;
    for (const [productId, requested] of quantities.entries()) {
      const product = root.products[productId];
      if (!product || product.active === false) {
        failure = "One of the selected products is no longer available.";
        return;
      }
      if (!Number.isSafeInteger(product.stock) || product.stock < requested.qty) {
        failure = `${product.name} does not have enough stock.`;
        return;
      }
      for (const size of requested.sizes.keys()) {
        if (Array.isArray(product.sizes) && product.sizes.length && !product.sizes.includes(size)) {
          failure = `Size ${size} is unavailable for ${product.name}.`;
          return;
        }
      }
      product.stock -= requested.qty;
      for (const [size, qty] of requested.sizes.entries()) {
        total += product.price * qty;
        entries.push({productId, name: product.name, price: product.price, qty, size, image: product.image || ""});
      }
    }
    if (!Number.isSafeInteger(total) || total < 1) {
      failure = "Order total is invalid.";
      return;
    }
    root.orders = root.orders || {};
    root.orders[orderId] = {
      id: orderId,
      customerUid: user.uid,
      customerName: cleanString(profile.name, "Name", 100),
      customerEmail: cleanString(user.token.email, "Email", 254),
      customerPhone: profile.phone,
      address: `${profile.address}, ${profile.pincode}`,
      items: entries,
      total,
      paymentMethod: "UPI",
      paymentStatus: "awaiting_payment",
      status: "awaiting_payment",
      createdAt: now
    };
    return root;
  }, undefined, false);

  if (!result.committed) {
    throw new HttpsError("failed-precondition", failure || "Order could not be placed. Please retry.");
  }
  return {orderId, total: result.snapshot.child("orders").child(orderId).child("total").val()};
});

exports.submitPaymentReference = onCall(async (request) => {
  const user = requireUser(request);
  const orderId = request.data?.orderId;
  const utr = cleanString(request.data?.utr, "UPI reference", 40);
  if (typeof orderId !== "string" || !/^[A-Za-z0-9_-]{1,100}$/.test(orderId) ||
      !/^[A-Za-z0-9-]{6,40}$/.test(utr)) {
    throw new HttpsError("invalid-argument", "Order ID or UPI reference is invalid.");
  }
  let failure = null;
  const result = await db.ref().transaction((root) => {
    failure = null;
    const order = root?.orders?.[orderId];
    if (!order) {
      failure = "Order not found.";
      return;
    }
    if (order.customerUid !== user.uid) {
      failure = "You cannot update this order.";
      return;
    }
    if (order.status !== "awaiting_payment" || order.paymentStatus !== "awaiting_payment") {
      failure = "This order is not awaiting a payment reference.";
      return;
    }
    const duplicateReference = Object.entries(root.orders || {}).some(([id, other]) =>
      id !== orderId && typeof other.utr === "string" && other.utr.toLowerCase() === utr.toLowerCase()
    );
    if (duplicateReference) {
      failure = "This payment reference has already been submitted.";
      return;
    }
    order.utr = utr;
    order.paymentStatus = "unverified";
    order.status = "pending";
    order.paymentReferenceSubmittedAt = Date.now();
    return root;
  }, undefined, false);
  if (!result.committed) {
    const code = failure === "Order not found." ? "not-found" :
      failure === "You cannot update this order." ? "permission-denied" : "failed-precondition";
    throw new HttpsError(code, failure || "Payment reference could not be saved.");
  }
  return {orderId};
});

exports.verifyOrderPayment = onCall(async (request) => {
  const user = requireUser(request);
  await requireAdmin(user.uid);
  const orderId = request.data?.orderId;
  if (typeof orderId !== "string" || !/^[A-Za-z0-9_-]{1,100}$/.test(orderId)) {
    throw new HttpsError("invalid-argument", "Order ID is invalid.");
  }
  const orderRef = ordersRef.child(orderId);
  let failure = null;
  const result = await orderRef.transaction((order) => {
    failure = null;
    if (!order) {
      failure = "Order not found.";
      return;
    }
    if (order.status !== "pending" || order.paymentStatus !== "unverified") {
      failure = "Payment is not awaiting verification.";
      return;
    }
    order.paymentStatus = "verified";
    order.paymentVerifiedAt = Date.now();
    order.paymentVerifiedBy = user.uid;
    return order;
  }, undefined, false);
  if (!result.committed) {
    throw new HttpsError(failure === "Order not found." ? "not-found" : "failed-precondition", failure || "Payment could not be verified.");
  }
  return {orderId};
});

exports.updateOrderStatus = onCall(async (request) => {
  const user = requireUser(request);
  await requireAdmin(user.uid);
  const {orderId, status} = request.data || {};
  if (typeof orderId !== "string" || !/^[A-Za-z0-9_-]{1,100}$/.test(orderId)) {
    throw new HttpsError("invalid-argument", "Order ID is invalid.");
  }
  if (!["accepted", "rejected", "delivered"].includes(status)) {
    throw new HttpsError("invalid-argument", "Order status is invalid.");
  }
  const orderRef = ordersRef.child(orderId);
  let failure = null;
  const result = await db.ref().transaction((root) => {
    failure = null;
    const order = root?.orders?.[orderId];
    if (!order) {
      failure = "Order not found.";
      return;
    }
    if (status === "accepted" && (order.paymentStatus !== "verified" || order.status !== "pending")) {
      failure = "Verify payment before accepting a pending order.";
      return;
    }
    if (status === "rejected" && !["pending", "awaiting_payment"].includes(order.status)) {
      failure = "Only unfinished orders can be rejected.";
      return;
    }
    if (status === "delivered" && order.status !== "accepted") {
      failure = "Accept the order before marking it delivered.";
      return;
    }
    if (status === "rejected") {
      for (const item of order.items || []) {
        const product = root.products?.[item.productId];
        if (product && Number.isSafeInteger(product.stock)) product.stock += item.qty;
      }
    }
    order.status = status;
    order.updatedAt = Date.now();
    order.updatedBy = user.uid;
    return root;
  }, undefined, false);
  if (!result.committed) {
    throw new HttpsError(failure === "Order not found." ? "not-found" : "failed-precondition", failure || "Order could not be updated.");
  }
  return {orderId, status};
});
