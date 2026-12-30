#include "LevelDesignMove.h"

#include "GameFramework/Actor.h"
#include "LevelDesignDoor.h"
#include "LevelDesignLift.h"
#include "UObject/UnrealType.h"

namespace
{
/** A function that takes one value of this kind and nothing else. */
template <typename PropertyType>
UFunction* FindSetter(const AActor& Target, const TCHAR* Name)
{
	UFunction* Function = Target.FindFunction(Name);
	return Function && Function->NumParms == 1 && CastField<PropertyType>(Function->PropertyLink)
		&& !Function->GetReturnProperty() ? Function : nullptr;
}
}

bool LevelDesign::SetOpen(AActor& Target, bool bOpen)
{
	if (ALevelDesignDoor* Door = Cast<ALevelDesignDoor>(&Target))
	{
		bOpen ? Door->Open() : Door->Close();
		return true;
	}
	if (ALevelDesignLift* Lift = Cast<ALevelDesignLift>(&Target))
	{
		Lift->SendTo(bOpen ? 1.0f : 0.0f);
		return true;
	}
	for (const TCHAR* Name : {TEXT("SetOpen"), TEXT("SetMoved")})
	{
		if (UFunction* Function = FindSetter<FBoolProperty>(Target, Name))
		{
			bool bValue = bOpen;
			Target.ProcessEvent(Function, &bValue);
			return true;
		}
	}
	if (UFunction* Function = FindSetter<FFloatProperty>(Target, TEXT("SendTo")))
	{
		float Stop = bOpen ? 1.0f : 0.0f;
		Target.ProcessEvent(Function, &Stop);
		return true;
	}
	for (const TCHAR* Name : {bOpen ? TEXT("Open") : TEXT("Close"), bOpen ? TEXT("TriggerCollapse") : TEXT("Mend")})
	{
		UFunction* Function = Target.FindFunction(Name);
		if (Function && Function->NumParms == 0)
		{
			Target.ProcessEvent(Function, nullptr);
			return true;
		}
	}
	return false;
}

TOptional<bool> LevelDesign::IsOpen(AActor& Target)
{
	if (const ALevelDesignLift* Lift = Cast<ALevelDesignLift>(&Target))
	{
		return Lift->IsSentToTop();
	}
	for (const TCHAR* Name : {TEXT("IsOpen"), TEXT("IsMoved")})
	{
		UFunction* Function = Target.FindFunction(Name);
		if (Function && Function->NumParms == 1 && CastField<FBoolProperty>(Function->GetReturnProperty()))
		{
			bool bResult = false;
			Target.ProcessEvent(Function, &bResult);
			return bResult;
		}
	}
	return {};
}
