import mongoose from "mongoose";

// Keep pending checkouts out of order history and revenue reports.
const checkoutSchema = new mongoose.Schema({
	user: { type: mongoose.Schema.Types.ObjectId, required: true, ref: "User" },
	products: [{
		product: { type: mongoose.Schema.Types.ObjectId, required: true, ref: "Product" },
		quantity: { type: Number, required: true },
		price: { type: Number, required: true },
	}],
	couponCode: String,
	amountPaise: { type: Number, required: true },
	createdAt: { type: Date, default: Date.now, expires: "30d" },
});

export default mongoose.model("Checkout", checkoutSchema);
