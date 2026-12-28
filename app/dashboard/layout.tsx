import { cookies } from "next/headers";
import { jwtVerify } from "jose";
import { ObjectId } from "mongodb";
import { getEncodedJwtSecret } from "@/lib/auth-secret";
import { getDb } from "@/lib/mongodb";
import Navbar from "@/components/Navbar";

export default async function DashboardLayout({ children }: { children: React.ReactNode }) {
    const session = cookies().get("session")?.value;
    let role = "PASSENGER";
    let displayName = "";
    let userCode = "";

    if (session) {
        try {
            const { payload } = await jwtVerify(session, getEncodedJwtSecret(), { algorithms: ["HS256"] });
            if (typeof payload.role === "string") {
                role = payload.role;
            }
            if (typeof payload.userId === "string" && ObjectId.isValid(payload.userId)) {
                const db = await getDb();
                const user = await db.collection("users").findOne(
                    { _id: new ObjectId(payload.userId) },
                    { projection: { username: 1, full_name: 1, user_id: 1 } }
                );
                if (user) {
                    displayName = (user.full_name as string) || (user.username as string) || "";
                    userCode = (user.user_id as string) || "";
                }
            }
        } catch { }
    }

    return (
        <>
            <Navbar role={role} displayName={displayName} userCode={userCode} />
            <div className="dashboard-content">
                {children}
            </div>
        </>
    );
}
