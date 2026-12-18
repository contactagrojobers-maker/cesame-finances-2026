/* Menu volontairement simplifie pour la Scolarite. */
const scolariteHiddenMenu=['#permanentStaffNav','#usersNav','[data-page="teachers"]','[data-page="forecasts"]','[data-page="audit"]','[data-page="account"]'];
const scolariteAllowedPages=['tasks','issues','sessions','dashboard','incomes','expenses','requests','planned','schooling','reports'];
const teachersAccess=()=>{const u=data.user||{};if(u.role==='Promoteur'||u.role==='Directeur')return 'full';return u.teachers_access==='full'||u.teachers_access==='pedagogic'?u.teachers_access:null;};
function applyScolariteMenu(){const isScolarite=data.user&&data.user.role==='Scolarité';const access=teachersAccess();scolariteHiddenMenu.forEach(selector=>document.querySelectorAll(selector).forEach(item=>item.classList.toggle('hidden',isScolarite&&!(selector==='[data-page="teachers"]'&&access))));document.body.classList.toggle('teachers-limited',access==='pedagogic');}
const scolariteRenderAll=renderAll;renderAll=function(){scolariteRenderAll();applyScolariteMenu();};
const protectedSetPage=setPage;setPage=function(page){if(data.user&&data.user.role==='Scolarité'&&!scolariteAllowedPages.includes(page)&&!(page==='teachers'&&teachersAccess()))return protectedSetPage('dashboard');return protectedSetPage(page);};
