const { admin, send, currentUser } = require('../_lib');
module.exports=async(req,res)=>{
  if(req.method!=='PATCH')return send(res,405,{error:'Méthode non autorisée.'});
  try {const actor=await currentUser(req);if(!actor)return send(res,401,{error:'Session expirée. Veuillez vous reconnecter.',code:'session'});if(!['Promoteur','Directeur'].includes(actor.role))return send(res,403,{error:'Seuls le Promoteur et le Directeur peuvent administrer les comptes.'});const id=req.query.id;const {name,role,password,active}=req.body||{};const db=admin();
    if(password){if(String(password).length<8)return send(res,400,{error:'Le mot de passe doit contenir au moins 8 caractères.'});const {error}=await db.auth.admin.updateUserById(id,{password});if(error)throw error;}
    const update={};if(name!==undefined)update.name=name;if(role!==undefined){if(!['Promoteur','Directeur','Scolarité'].includes(role))return send(res,400,{error:'Rôle invalide.'});update.role=role;}if(active!==undefined)update.active=active;if(req.body&&req.body.teachers_access!==undefined){const a=req.body.teachers_access||null;if(a!==null&&!['full','pedagogic'].includes(a))return send(res,400,{error:'Accès invalide.'});update.teachers_access=a;}
    if(Object.keys(update).length){const {error}=await db.from('profiles').update(update).eq('id',id);if(error)throw error;}
    return send(res,200,{ok:true});
  }catch(error){return send(res,500,{error:error.message||'Erreur serveur.'});}
};
